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

test("new recovery uses the async OS store and fails closed on lock, denial and timeout", async (t) => {
  const { recordingCrypto } = require("../../src/helpers/ucapikaCloud");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ucapika-async-vault-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const osStore = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => "test",
    encryptStringAsync: async (value) => {
      assert.equal(value, "dGVzdA==");
      return Buffer.from("sealed");
    },
    decryptStringAsync: async (buffer) => {
      assert.equal(buffer.toString(), "sealed");
      return { result: "dGVzdA==" };
    },
  };
  const crypto = recordingCrypto(osStore, 100);
  const vault = recoveryStore(dir, crypto);
  const id = await vault.add(Buffer.from("test"));
  assert.equal((await vault.read(id)).toString(), "test");
  assert.equal((await fs.readFile(path.join(dir, id))).includes("dGVzdA=="), false);
  osStore.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(crypto.check());
  await assert.rejects(vault.add(Buffer.from("test")));
  await assert.rejects(vault.read(id));
  osStore.isAsyncEncryptionAvailable = async () => new Promise(() => {});
  await assert.rejects(crypto.check(), /unavailable/);
  assert.deepEqual(await vault.list(), [id]);
});

test("pilot consent needs the top-level panel, permission and unlocked storage before any upload", async (t) => {
  const { registerCloud } = require("../../src/helpers/ucapikaCloud");
  const { EventEmitter } = require("node:events");
  const Module = require("node:module");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ucapika-consent-"));
  const env = process.env;
  t.after(async () => {
    process.env = env;
    await fs.rm(root, { recursive: true, force: true });
  });
  process.env = { ...env, UCAPIKA_GUEST_TOKEN: "x".repeat(36), UCAPIKA_PRIVATE_PILOT: "1" };
  const api = {};
  const sender = new EventEmitter();
  sender.isDestroyed = () => false;
  sender.mainFrame = {};
  const panel = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame: sender.mainFrame };
  let open = false,
    localOnly = false;
  const original = Module._load;
  Module._load = function (name, ...rest) {
    if (name === "electron")
      return {
        safeStorage: {
          isAsyncEncryptionAvailable: async () => open,
          getSelectedStorageBackend: () => "test",
        },
      };
    return original.call(this, name, ...rest);
  };
  try {
    registerCloud(
      {
        handle: (channel, fn) => {
          api[channel] = fn;
        },
      },
      {
        windowManager: { controlPanelWindow: panel },
        refreshEffectivePolicy: async () => ({ success: true, status: "unmanaged", localOnly }),
      },
      { getPath: () => root }
    );
  } finally {
    Module._load = original;
  }
  const invoke = api["ucapika-cloud"];
  t.mock.method(globalThis, "fetch", async () => assert.fail("Unexpected upload"));
  assert.equal(
    (await invoke({ ...event, senderFrame: {} }, "consent", { enabled: true })).error,
    "blocked"
  );
  assert.equal((await invoke(event, "consent", { enabled: true })).error, "storage");
  assert.equal((await invoke(event, "status")).enabled, false);
  open = true;
  localOnly = true;
  assert.equal((await invoke(event, "consent", { enabled: true })).error, "blocked");
  localOnly = false;
  assert.equal((await invoke(event, "consent", { enabled: true })).enabled, true);
  open = false;
  assert.equal(
    (await invoke(event, "transcribe", { audio: new ArrayBuffer(32044) })).error,
    "storage"
  );
  assert.equal((await invoke(event, "consent", { enabled: false })).enabled, false);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  assert.equal(sender.listenerCount("destroyed"), 0);
});
