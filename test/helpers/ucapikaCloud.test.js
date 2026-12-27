const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { infer, recoveryStore } = require("../../src/helpers/ucapikaCloud");
test("local retry vault commits atomically, rejects traversal and deletes a take", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ucapika-vault-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = recoveryStore(dir, {
    encrypt: (s) => Buffer.from(s),
    decrypt: (b) => ({ value: b.toString() }),
  });
  const bytes = Buffer.from("fixture");
  const id = await store.add(bytes);
  assert.deepEqual(await store.list(), [id]);
  assert.deepEqual(await store.read(id), bytes);
  await assert.rejects(store.read("../escape"));
  await store.remove(id);
  assert.deepEqual(await store.list(), []);
});
test("split stream exposes summary progress, handles limits and cancellation", async () => {
  const signal = new AbortController().signal;
  let progress = 0;
  const send = async (url, options) => {
    assert.equal(url, "http://127.0.0.1:47831/note");
    assert.equal(options.redirect, "error");
    return new Response(new Blob(['{"text":"tes', 't"}\n{"summary":"ok"}\n']).stream());
  };
  const args = ["guest", Buffer.alloc(2), true, signal, () => progress++];
  assert.deepEqual(await infer(...args, send), { text: "test", summary: "ok" });
  assert.equal(progress, 1);
  await assert.rejects(
    infer(...args, async () => new Response(null, { status: 429 })),
    { limited: true }
  );
  await assert.rejects(
    infer("guest", Buffer.alloc(2), true, AbortSignal.abort(), () => {}, send),
    { name: "AbortError" }
  );
});
