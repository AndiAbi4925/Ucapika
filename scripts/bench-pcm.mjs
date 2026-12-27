// node --import tsx scripts/bench-pcm.mjs
// Isolate stop-to-Blob cost from the microphone, provider and model.
import assert from "node:assert/strict";
import { PcmTap } from "../src/helpers/pcmTap.js";

globalThis.AudioContext = class {
  audioWorklet = { addModule: async () => {} };
  createMediaStreamSource() {
    return { connect() {}, disconnect() {} };
  }
  async close() {}
};
globalThis.AudioWorkletNode = class {
  port = { postMessage: () => this.port.onmessage({ data: "flushed" }) };
  disconnect() {}
};
for (const seconds of [5, 60, 240]) {
  const times = [];
  const frames = Array.from(
    { length: seconds * 10 },
    (_, i) => new Int16Array(1600).fill(i).buffer
  );
  for (let run = -5; run < 31; run++) {
    let now = 0;
    const tap = new PcmTap("", { now: () => now });
    tap.attach({});
    await tap._ready;
    for (const frame of frames) tap._onMessage(frame);
    now = seconds * 1000;
    const start = performance.now();
    const wav = await tap.stop();
    if (run >= 0) times.push(performance.now() - start);
    assert.equal(wav.size, 44 + seconds * 32000);
    const samples = new Int16Array(await wav.arrayBuffer(), 44);
    frames.forEach((_, i) => assert.equal(samples[1600 * i + 1599], i));
  }
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({ seconds, medianMs: times[15], p95Ms: times[29] }));
}
