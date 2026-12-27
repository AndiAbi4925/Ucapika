const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { gateway, budget, seconds } = require("../../gateway/server");
const { buildWav } = require("../../src/utils/wavBuilder.ts");
const token = "x".repeat(48);
async function setup(t, provider, timeout) {
  const server = gateway({ token, provider, ledger: budget(":memory:"), timeout });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return (body, headers = {}) =>
    fetch("http://127.0.0.1:" + server.address().port + "/note", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "audio/wav", ...headers },
      body,
    });
}
const wav = () => buildWav(new Int16Array(16000), 16000);
test("budget measures canonical WAV, bills minimum duration and limits audio and spend", async () => {
  const data = Buffer.from(await wav().arrayBuffer());
  assert.equal(seconds(data), 10);
  data[24] = 0;
  assert.equal(seconds(data), 0);
  let now = 0;
  const ledger = budget(":memory:", () => now);
  ledger.reserve(300);
  ledger.reserve(300);
  assert.throws(() => ledger.reserve(10), { status: 429 });
  now += 86400000;
  for (let i = 0; i < 6; i++) ledger.reserve(0);
  assert.throws(() => ledger.reserve(0), { status: 429 });
  ledger.close();
});
test("loopback authenticates, rejects browser and malformed uploads, keeps transcript on summary failure", async (t) => {
  const post = await setup(t, {
    transcribe: async (_wav, _signal, reserve) => {
      reserve();
      return "Hello";
    },
    summarize: async () => {
      throw Error("sensitive");
    },
  });
  assert.equal((await post(wav(), { authorization: "wrong" })).status, 401);
  assert.equal((await post(wav(), { origin: "https://example.org" })).status, 401);
  assert.equal((await post(Buffer.alloc(4096))).status, 400);
  const result = await post(wav());
  assert.deepEqual(
    (await result.text())
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x)),
    [{ text: "Hello" }, { summaryUnavailable: true }]
  );
  for (let i = 0; i < 4; i++) await post(wav());
  assert.equal((await post(wav())).status, 429);
});
test("deadline cancels provider work and hides errors", async (t) => {
  const post = await setup(
    t,
    {
      transcribe: async (_wav, signal) => {
        await once(signal, "abort");
        signal.throwIfAborted();
      },
    },
    25
  );
  const response = await post(wav());
  assert.equal(response.status, 504);
  assert.equal(await response.text(), "");
});
