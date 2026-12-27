import { useEffect, useRef, useState } from "react";
type Note = { title: string; content: string };
type Snapshot = { id: string; time: string; bytes: number };

export function UcapikaBackup({
  note,
  restore,
  disabled,
}: {
  note: Note | null;
  restore: (note: Note) => Promise<void>;
  disabled: boolean;
}) {
  const api = window.electronAPI.ucapikaBackup;
  const [available, setAvailable] = useState(false);
  const [connected, setConnected] = useState(false);
  const [working, setWorking] = useState("");
  const [status, setStatus] = useState("");
  const [items, setItems] = useState<Snapshot[]>([]);
  const [remove, setRemove] = useState("");
  const attempt = useRef(0);
  useEffect(() => {
    if (!api) return;
    let active = true;
    void api("status")
      .then((s) => {
        if (!active) return;
        setAvailable(!!s.available);
        setConnected(!!s.connected);
      })
      .catch(() => {});
    return () => {
      active = false;
      attempt.current++;
    };
  }, [api]);
  if (!available) return null;

  async function run(
    action: "connect" | "disconnect" | "upload" | "restore" | "delete" | "list",
    id = ""
  ) {
    const ticket = ++attempt.current;
    setWorking(action);
    setStatus("");
    setRemove("");
    try {
      const result = await api(
        action,
        action === "upload" && note ? { title: note.title, content: note.content } : { id }
      );
      if (ticket !== attempt.current) return;
      if (result.error || result.available === false) throw new Error();
      if (action === "disconnect") {
        setItems([]);
        setConnected(false);
        setStatus("Signed out. Your backups remain in Drive.");
        return;
      }
      if (action === "connect") setConnected(true);
      if (action === "restore") {
        if (!result.note) throw new Error();
        await restore(result.note);
        setStatus("Restored as a new local note.");
        return;
      }
      if (action === "upload") setStatus("Backed up to Drive.");
      if (action === "delete") setStatus("Deleted the backup from Drive.");
      const list = action === "list" ? result : await api("list");
      if (ticket !== attempt.current) return;
      if (!list.items) throw new Error();
      setItems(list.items);
      if (!list.items.length) setStatus("No backups in Drive.");
    } catch {
      const state = await api("status").catch(() => null);
      if (ticket !== attempt.current) return;
      if (!state?.connected) {
        setItems([]);
        setConnected(false);
      }
      setStatus(
        state?.connected
          ? "Couldn’t finish. Refresh the list before trying again."
          : "Couldn’t connect. Sign in to try again."
      );
    } finally {
      if (ticket === attempt.current) setWorking("");
    }
  }
  const locked = disabled || !!working;
  return (
    <details>
      <summary>Google Drive backup</summary>
      <p>
        Automatic sync is off. Only the title and text of a note you choose are sent to Google. Each
        backup is a separate copy, up to 1 MB. Restoring keeps the original.
      </p>
      <div className="uc-actions">
        {!connected && !working && (
          <button
            className="uc-button"
            type="button"
            disabled={disabled}
            onClick={() => void run("connect")}
          >
            Sign in with Google
          </button>
        )}
        {connected && (
          <>
            <button
              className="uc-button"
              type="button"
              disabled={!note || locked}
              onClick={() => void run("upload")}
            >
              Back up this note
            </button>
            <button
              className="uc-button"
              type="button"
              disabled={locked}
              onClick={() => void run("list")}
            >
              Refresh backups
            </button>
          </>
        )}
        {(connected || working === "connect") && (
          <button
            type="button"
            className="uc-button"
            disabled={working === "disconnect"}
            onClick={() => void run("disconnect")}
          >
            {connected ? "Sign out" : "Cancel"}
          </button>
        )}
      </div>
      <p role="status">
        {working === "connect" ? "Continue in your browser." : working ? "Working…" : status}
      </p>
      {items.map((item) => (
        <div className="uc-actions" key={item.id}>
          <span>
            {new Date(item.time).toLocaleString()} · {item.bytes} bytes
          </span>
          <button
            className="uc-button"
            type="button"
            disabled={locked}
            onClick={() => void run("restore", item.id)}
          >
            Restore copy
          </button>
          <button
            className="uc-button"
            type="button"
            disabled={locked}
            onClick={() => (remove === item.id ? void run("delete", item.id) : setRemove(item.id))}
          >
            {remove === item.id ? "Permanently delete" : "Delete backup"}
          </button>
          {remove === item.id && (
            <button
              type="button"
              className="uc-button"
              disabled={locked}
              onClick={() => setRemove("")}
            >
              Cancel
            </button>
          )}
        </div>
      ))}
    </details>
  );
}
