const { randomUUID } = require("node:crypto");
const { isFromWindow } = require("./ipcSender");

const scope = "https://www.googleapis.com/auth/drive.appdata";
const files = "https://www.googleapis.com/drive/v3/files";
const filename = "ucapika-note-v1.json";
const limit = 1024 * 1024;
function snapshot(note) {
  if (
    typeof note?.title !== "string" ||
    typeof note?.content !== "string" ||
    !(note.title.trim() || note.content.trim())
  )
    throw new Error("Invalid note");
  const copy = { title: note.title, content: note.content };
  if (Buffer.byteLength(JSON.stringify(copy)) > limit) throw new Error("Too large");
  return copy;
}

function backupSession(clientId, flow, request = fetch) {
  let auth, pending;
  const visible = new Set();
  const clear = () => {
    auth = null;
    visible.clear();
    pending?.abort();
  };
  return async (action, data = {}) => {
    if (action === "disconnect") clear();
    if (auth && auth.until <= Date.now()) clear();
    if (action === "status" || action === "disconnect")
      return { available: true, connected: !!auth };
    if (pending) return { error: "busy" };
    pending = new AbortController();
    const { signal } = pending;
    async function call(url, options = {}) {
      const result = await request(url, {
        ...options,
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        headers: { ...options.headers, ...(auth ? { Authorization: "Bearer " + auth.token } : {}) },
      });
      if (result.status === 401) clear();
      signal.throwIfAborted();
      if (!result.ok) throw new Error("Drive unavailable");
      return result;
    }
    try {
      if (action === "connect" && !auth) {
        const session = await flow({
          errorParam: "backup_error",
          signal,
          callbackPath: "/callback",
          buildAuthUrl(redirect_uri, state, code_challenge) {
            const params = new URLSearchParams({
              client_id: clientId,
              scope,
              redirect_uri,
              state,
              code_challenge,
              code_challenge_method: "S256",
              prompt: "select_account",
              response_type: "code",
              access_type: "online",
            });
            return "https://accounts.google.com/o/oauth2/v2/auth?" + params;
          },
          async handleCallback(code, redirect_uri, code_verifier) {
            const result = await call("https://oauth2.googleapis.com/token", {
              method: "POST",
              body: new URLSearchParams({
                code,
                redirect_uri,
                code_verifier,
                client_id: clientId,
                grant_type: "authorization_code",
              }),
            });
            const token = await result.json();
            if (
              !token.access_token ||
              !Number.isFinite(token.expires_in) ||
              token.expires_in <= 30 ||
              !token.scope?.split(" ").includes(scope)
            )
              throw new Error("Backup access unavailable");
            return {
              token: token.access_token,
              until: Date.now() + (token.expires_in - 30) * 1000,
            };
          },
          renderResultPage: ({ ok }) =>
            "<title>Ucapika</title><p>" +
            (ok ? "Connected. Return to Ucapika." : "Could not connect. Try again in Ucapika.") +
            "</p>",
        });
        signal.throwIfAborted();
        auth = session;
        return { connected: true };
      }
      if (!auth) return { error: "signed-out" };
      if (action === "list") {
        const items = [];
        let pageToken = "";
        do {
          const params = new URLSearchParams({
            spaces: "appDataFolder",
            q: "name = '" + filename + "' and trashed = false",
            fields: "nextPageToken,files(id,createdTime,size)",
            orderBy: "createdTime desc",
            pageSize: "1000",
          });
          if (pageToken) params.set("pageToken", pageToken);
          const result = await (await call(files + "?" + params)).json();
          for (const item of result.files) {
            if (
              /^[a-zA-Z0-9_-]{1,256}$/.test(item.id) &&
              Number.isFinite(Date.parse(item.createdTime))
            )
              items.push({ id: item.id, time: item.createdTime, bytes: Number(item.size) });
          }
          pageToken = result.nextPageToken;
        } while (pageToken);
        signal.throwIfAborted();
        visible.clear();
        items.forEach((item) => visible.add(item.id));
        return { items };
      }
      if (action === "upload") {
        const boundary = randomUUID();
        const part = (value) =>
          "--" +
          boundary +
          "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
          JSON.stringify(value) +
          "\r\n";
        await call("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", {
          method: "POST",
          headers: { "Content-Type": "multipart/related; boundary=" + boundary },
          body:
            part({ name: filename, parents: ["appDataFolder"] }) +
            part(snapshot(data)) +
            "--" +
            boundary +
            "--\r\n",
        });
        return {};
      }
      if (!visible.has(data.id)) return { error: "invalid" };
      if (action === "delete") {
        await call(files + "/" + data.id, { method: "DELETE" });
        visible.delete(data.id);
        return {};
      }
      if (action !== "restore") return { error: "invalid" };
      const response = await call(files + "/" + data.id + "?alt=media");
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        if ((size += chunk.length) > limit) throw new Error("Too large");
        chunks.push(chunk);
      }
      signal.throwIfAborted();
      return { note: snapshot(JSON.parse(Buffer.concat(chunks).toString("utf8"))) };
    } catch {
      return { error: auth ? "unavailable" : "signed-out" };
    } finally {
      pending = null;
    }
  };
}
function registerBackup(ipc, owner) {
  const id = process.env.UCAPIKA_GOOGLE_CLIENT_ID;
  let session;
  let generation = 0;
  ipc.handle("ucapika-backup", async (event, action, data) => {
    if (
      !isFromWindow(event, owner.windowManager.controlPanelWindow) ||
      !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id || "")
    )
      return { available: false };
    if (!session) {
      session = backupSession(id, require("./oauthLoopbackFlow").runOAuthLoopbackFlow);
      event.sender.once("destroyed", () => {
        void session("disconnect");
        session = null;
      });
    }
    const current = session;
    if (action === "disconnect") {
      generation++;
      return current(action);
    }
    const ticket = generation;
    try {
      const policy = await owner.refreshEffectivePolicy(event);
      if (ticket !== generation) return { error: "signed-out" };
      if (
        policy.success &&
        policy.status === "unmanaged" &&
        !policy.localOnly &&
        !policy.managed &&
        current === session
      )
        return current(action, data);
    } catch {
      /* Fail closed when policy cannot be verified. */
    }
    await current("disconnect");
    return { available: false, error: "blocked" };
  });
}
module.exports = { backupSession, registerBackup };
