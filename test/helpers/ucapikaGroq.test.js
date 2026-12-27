const test = require("node:test");
const assert = require("node:assert/strict");
const { groq } = require("../../gateway/groq");
test("Groq uses multilingual WAV, fixed model and minimal summary payload", async () => {
  const calls = [];
  const provider = groq("fixture", async (url, options) => {
    calls.push([url, options]);
    return Response.json(
      calls.length === 1
        ? { text: " Besok, team meeting. " }
        : { choices: [{ message: { content: "Besok rapat." } }] }
    );
  });
  const signal = new AbortController().signal;
  let charges = 0;
  const text = await provider.transcribe(Buffer.from("audio"), signal, () => charges++);
  assert.equal(text, "Besok, team meeting.");
  assert.equal(await provider.summarize(text, signal, () => charges++), "Besok rapat.");
  const [url, options] = calls[0];
  assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
  assert.equal(options.headers.Authorization, "Bearer fixture");
  assert.equal(options.body.get("language"), null);
  assert.equal(options.body.get("model"), "whisper-large-v3-turbo");
  assert.equal(await options.body.get("file").text(), "audio");
  assert.equal(JSON.parse(calls[1][1].body).messages[1].content, text);
  assert.equal(charges, 2);
});
test("retry once with a new reservation, suppress remote details and honor abort", async () => {
  let charges = 0;
  const provider = groq("fixture", async () => new Response("do not expose", { status: 503 }));
  await assert.rejects(
    provider.transcribe(Buffer.alloc(2), new AbortController().signal, () => charges++),
    /^Error: Provider unavailable$/
  );
  assert.equal(charges, 2);
  await assert.rejects(
    provider.transcribe(Buffer.alloc(2), AbortSignal.abort(), () => charges++),
    { name: "AbortError" }
  );
  assert.equal(charges, 2);
});
