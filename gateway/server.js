const http = require("node:http");
const { timingSafeEqual } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { groq } = require("./groq");

const MAX_BYTES = 44 + 32000 * 300;
function seconds(wav) {
  if (
    wav.length < 300 ||
    wav.length > MAX_BYTES ||
    wav.length % 2 ||
    wav.readUInt32LE(4) !== wav.length - 8 ||
    wav.readUInt32LE(40) !== wav.length - 44 ||
    wav.toString("hex", 0, 4) !== "52494646" ||
    wav.toString("hex", 8, 40) !==
      "57415645666d74201000000001000100803e0000007d00000200100064617461"
  )
    return 0;
  return Math.max(10, Math.ceil((wav.length - 44) / 32000));
}

// One private pilot credential per process. Atomic, persistent UTC-day
// reservations. Failed attempts are charged to avoid retry amplification.
function budget(file, now = Date.now) {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS usage (day INTEGER PRIMARY KEY, audio INTEGER, micros INTEGER)"
  );
  const spend = db.prepare(`INSERT INTO usage VALUES(?,?,?) ON CONFLICT(day)
    DO UPDATE SET audio=audio+excluded.audio, micros=micros+excluded.micros
    WHERE audio+excluded.audio<=600 AND micros+excluded.micros<=20000`);
  return {
    reserve(duration) {
      // $0.04/hour, rounded up per second. $0.003 covers <=12k input bytes
      // and 768 completion tokens including model overhead at pilot pricing.
      const cost = duration ? duration * 12 : 3000;
      if (
        duration > 600 ||
        cost > 20000 ||
        !spend.run(Math.floor(now() / 86400000), duration, cost).changes
      )
        throw Object.assign(new Error("Daily allowance reached"), { status: 429 });
    },
    close: () => db.close(),
  };
}

function gateway({ token, provider, ledger, timeout = 45000 }) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token || ""))
    throw new Error("Missing private guest credential");
  const expected = Buffer.from("Bearer " + token);
  let busy = false,
    recent = [];
  const server = http.createServer(
    { requestTimeout: 15000, headersTimeout: 5000 },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const fail = (status) => {
        res.writeHead(status);
        res.end();
      };
      const actual = Buffer.from(req.headers.authorization || "");
      if (
        req.headers.origin ||
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        return fail(401);
      if (req.method !== "POST" || !["/dictate", "/note"].includes(req.url)) return fail(404);
      const size = Number(req.headers["content-length"]);
      if (
        req.headers["content-type"] !== "audio/wav" ||
        !Number.isSafeInteger(size) ||
        size < 300 ||
        size > MAX_BYTES
      )
        return fail(413);
      recent = recent.filter((at) => Date.now() - at < 60000);
      if (busy || recent.length >= 6) return fail(429);
      recent.push(Date.now());
      busy = true;
      const disconnected = new AbortController();
      res.once("close", () => disconnected.abort());
      const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(timeout)]);
      const emit = (event) => res.write(JSON.stringify(event) + "\n");
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const wav = Buffer.concat(chunks);
        const duration = seconds(wav);
        if (!duration || wav.length !== size) return fail(400);
        signal.throwIfAborted();
        const text = await provider.transcribe(wav, signal, () => ledger.reserve(duration));
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        emit({ text });
        if (req.url === "/note" && text) {
          try {
            const summary = await provider.summarize(text, signal, () => ledger.reserve(0));
            emit({ summary });
          } catch {
            emit({ summaryUnavailable: true });
          }
        }
        res.end();
      } catch (error) {
        if (!res.destroyed && !res.headersSent)
          fail(error.status === 429 ? 429 : signal.aborted ? 504 : 502);
        else res.end();
      } finally {
        busy = false;
      }
    }
  );
  server.maxConnections = 8;
  server.on("close", ledger.close);
  return server;
}
if (require.main === module) {
  if (process.env.UCAPIKA_PRIVATE_PILOT !== "1") throw new Error("Private pilot is disabled");
  gateway({
    token: process.env.UCAPIKA_GUEST_TOKEN,
    provider: groq(process.env.GROQ_API_KEY),
    ledger: budget("usage.sqlite"),
  }).listen(47831, "127.0.0.1");
}
module.exports = { gateway, budget, seconds };
