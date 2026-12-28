const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { isFromWindow } = require("./ipcSender");

const idPattern = /^[a-f0-9-]{36}$/;
const maxSize = 9600044;

// Keep new recordings separate from legacy provider credentials. macOS can
// require interactive approval, so the main thread must never wait synchronously.
function recordingCrypto(osStore, timeout = 15000) {
  const prefix = Buffer.from("UCAP-OS1\n");
  async function bounded(operation) {
    let timer;
    try {
      return await Promise.race([
        operation(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Secure storage unavailable")), timeout);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async function ready() {
    if (!(await osStore.isAsyncEncryptionAvailable()))
      throw new Error("Secure storage unavailable");
    if (process.platform === "linux" && osStore.getSelectedStorageBackend() === "basic_text")
      throw new Error("Secure storage unavailable");
  }
  return {
    check: () => bounded(ready),
    encrypt: (value) =>
      bounded(async () => {
        await ready();
        return Buffer.concat([prefix, await osStore.encryptStringAsync(value)]);
      }),
    decrypt: (bytes) =>
      bounded(async () => {
        if (!bytes.subarray(0, prefix.length).equals(prefix)) {
          // Only a user-initiated read of an early pilot take needs the old key.
          return require("./secretCrypto").decrypt(bytes);
        }
        await ready();
        const { result } = await osStore.decryptStringAsync(bytes.subarray(prefix.length));
        return { value: result };
      }),
  };
}

function recoveryStore(root, crypto) {
  async function list() {
    const files = await fs.readdir(root).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    return files.filter((name) => idPattern.test(name));
  }
  return {
    list,
    async add(audio) {
      if (!audio.length || audio.length > maxSize || (await list()).length >= 10)
        throw new Error("Storage unavailable");
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const id = randomUUID();
      const file = path.join(root, id);
      const bytes = await crypto.encrypt(audio.toString("base64"));
      await fs.writeFile(file + ".tmp", bytes, { flag: "wx", mode: 0o600, flush: true });
      await fs.rename(file + ".tmp", file);
      return id;
    },
    async read(id) {
      if (!idPattern.test(id)) throw new Error("Invalid take");
      return Buffer.from(
        (await crypto.decrypt(await fs.readFile(path.join(root, id)))).value,
        "base64"
      );
    },
    async remove(id) {
      if (!idPattern.test(id)) throw new Error("Invalid take");
      await fs.rm(path.join(root, id), { force: true });
    },
  };
}

async function infer(token, audio, note, signal, onText, request = fetch) {
  const response = await request("http://127.0.0.1:47831/" + (note ? "note" : "dictate"), {
    method: "POST",
    redirect: "error",
    signal,
    body: audio,
    headers: { "Content-Type": "audio/wav", Authorization: "Bearer " + token },
  });
  if (!response.ok)
    throw Object.assign(new Error("Service unavailable"), { limited: response.status === 429 });
  let pending = "",
    text,
    summary;
  try {
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      pending += chunk;
      if (pending.length > 200000) throw new Error("Invalid response");
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (text === undefined && typeof event.text === "string" && event.text.length <= 32000) {
          text = event.text.trim();
          if (note && text) onText();
        } else if (note && typeof event.summary === "string" && event.summary.length <= 4000)
          summary = event.summary;
      }
    }
  } catch (error) {
    if (!text || signal.aborted) throw error;
  }
  signal.throwIfAborted();
  if (text === undefined) throw new Error("Missing result");
  return { text, summary };
}

function registerCloud(ipc, owner, app) {
  const token = process.env.UCAPIKA_GUEST_TOKEN;
  const configured =
    process.env.UCAPIKA_PRIVATE_PILOT === "1" && /^[A-Za-z0-9_-]{32,128}$/.test(token || "");
  const root = path.join(app.getPath("userData"), "ucapika-retry");
  const crypto = recordingCrypto(require("electron").safeStorage);
  const store = recoveryStore(root, crypto);
  const windows = owner.windowManager;
  const active = new Map();
  const allowed = async (event) => {
    if (!configured) return false;
    const policy = await owner.refreshEffectivePolicy(event);
    return (
      policy.success === true &&
      policy.status === "unmanaged" &&
      !policy.localOnly &&
      !policy.managed
    );
  };
  const consent = path.join(root, "consent-v1");
  const enabled = async () =>
    fs.readFile(consent, "utf8").then(
      (v) => v === "groq",
      () => false
    );
  ipc.handle("ucapika-cloud", async (event, action, options = {}) => {
    const panel = isFromWindow(event, windows.controlPanelWindow);
    if (!panel && !isFromWindow(event, windows.mainWindow)) return { error: "blocked" };
    const sender = event.sender;
    if (action === "cancel") {
      active.get(sender)?.abort();
      return {};
    }
    try {
      if (panel && action === "status")
        return {
          available: await allowed(event),
          enabled: await enabled(),
          pending: await store.list(),
        };
      if (panel && action === "consent") {
        if (options.enabled === true) {
          if (!(await allowed(event))) return { error: "blocked" };
          await crypto.check();
          await fs.mkdir(root, { recursive: true, mode: 0o700 });
          await fs.writeFile(consent, "groq", { mode: 0o600 });
        } else {
          for (const controller of active.values()) controller.abort();
          await fs.rm(consent, { force: true });
        }
        return { enabled: await enabled() };
      }
      if (panel && action === "delete") {
        await store.remove(options.id);
        return {};
      }
      if (panel && action === "export") {
        const audio = await store.read(options.id);
        const { filePath } = await require("electron").dialog.showSaveDialog(
          windows.controlPanelWindow,
          { defaultPath: "Recording.wav", filters: [{ name: "WAV", extensions: ["wav"] }] }
        );
        if (filePath) await fs.writeFile(filePath, audio, { mode: 0o600 });
        return {};
      }
      if (action !== "transcribe" || (options.id && !panel) || active.size || !(await enabled()))
        return { error: "blocked" };
      if (active.size) return { error: "busy" };
      const controller = new AbortController();
      active.set(sender, controller);
      const abort = () => controller.abort();
      sender.once("destroyed", abort);
      let id = options.id;
      try {
        if (!id && (!(options.audio instanceof ArrayBuffer) || options.audio.byteLength > maxSize))
          return { error: "invalid" };
        const audio = id ? await store.read(id) : Buffer.from(options.audio);
        if (!id) id = await store.add(audio);
        if (!(await allowed(event)) || !(await enabled())) return { error: "offline", id };
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(50000)]);
        const result = await infer(token, audio, options.note === true, signal, () => {
          if (!sender.isDestroyed()) sender.send("ucapika-summarizing");
        });
        if (!result.text) return { error: "empty", id };
        return { ...result, id };
      } catch (error) {
        if (controller.signal.aborted && id && !options.id && !sender.isDestroyed())
          await store.remove(id);
        return { id, error: !id ? "storage" : error.limited ? "limit" : "offline" };
      } finally {
        active.delete(sender);
        sender.removeListener("destroyed", abort);
      }
    } catch {
      return { error: "storage" };
    }
  });
  ipc.handle("ucapika-cloud-delivered", async (event, id) => {
    if (
      !isFromWindow(event, windows.mainWindow) &&
      !isFromWindow(event, windows.controlPanelWindow)
    )
      return false;
    return store.remove(id).then(
      () => true,
      () => false
    );
  });
}
module.exports = { registerCloud, infer, recoveryStore, recordingCrypto };
