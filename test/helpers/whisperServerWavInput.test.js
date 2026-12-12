const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const WhisperServerManager = require("../../src/helpers/whisperServer");
const { insertWavChunk, pcm16Mono16kWav } = require("./harness/wavFixtures");

function startServer(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function serveTranscript(t, onBody) {
  const { server, port } = await startServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      onBody(Buffer.concat(chunks));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ text: "hello" }));
    });
  });
  t.after(() => server.close());
  return port;
}

function createManager(port, canConvert) {
  const manager = new WhisperServerManager();
  Object.assign(manager, {
    ready: true,
    hostname: "127.0.0.1",
    port,
    useCuda: false,
    useVulkan: false,
    canConvert,
    process: {},
    modelPath: "/tmp/model.bin",
    lastStartOptions: { useCuda: false, useVulkan: false },
  });
  return manager;
}

test("a 16 kHz mono PCM16 WAV is posted as-is, with no FFmpeg pass", async (t) => {
  let body = null;
  const manager = createManager(await serveTranscript(t, (received) => (body = received)), false);
  manager._convertToWav = async () => {
    throw new Error("FFmpeg must not run for a ready WAV");
  };
  const wav = pcm16Mono16kWav();

  const result = await manager.transcribe(wav);

  assert.equal(result.text, "hello");
  assert.ok(body.includes(wav), "the WAV bytes reach whisper-server unchanged");
});

test("decoded digital silence skips Whisper while one quiet sample still reaches it", async (t) => {
  let requests = 0;
  const manager = createManager(await serveTranscript(t, () => requests++), true);
  const silence = insertWavChunk(pcm16Mono16kWav([0, 0]), "JUNK", Buffer.from("tag"), 36);
  manager._convertToWav = async () => silence;

  assert.deepEqual(await manager.transcribe(silence), { text: "" });
  assert.deepEqual(await manager.transcribe(Buffer.from("encoded clip")), { text: "" });
  assert.equal(requests, 0);
  assert.equal((await manager.transcribe(pcm16Mono16kWav([0, 1, 0]))).text, "hello");
  assert.equal(requests, 1);
});

test("any other input still goes through FFmpeg", async (t) => {
  const manager = createManager(await serveTranscript(t, () => {}), true);
  let conversions = 0;
  manager._convertToWav = async (buffer) => {
    conversions += 1;
    return buffer;
  };

  await manager.transcribe(Buffer.from("webm bytes"));

  assert.equal(conversions, 1);
});

test("whisper-server error reporting omits the response body", async (t) => {
  t.mock.method(http, "request", (_options, onResponse) =>
    Object.assign(new EventEmitter(), {
      write() {},
      end() {
        onResponse(Object.assign(Readable.from(["private dictation text"]), { statusCode: 422 }));
      },
    })
  );
  const manager = createManager(0, false);
  await assert.rejects(manager.transcribe(pcm16Mono16kWav()), {
    message: "whisper-server returned status 422",
  });
});
