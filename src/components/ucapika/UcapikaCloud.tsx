import { useCallback, useEffect, useState } from "react";

export function useSpeechRoute() {
  const api = window.electronAPI;
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const state = await api.ucapikaCloud("status");
      if (state.error) throw new Error();
      setPending(state.pending ?? []);
      setAvailable(Boolean(state.available));
      setEnabled(Boolean(state.enabled));
      localStorage.setItem("ucapikaCloud", String(Boolean(state.enabled)));
    } catch {
      setError("Couldn’t read speech settings. Reopen Ucapika and try again.");
    }
  }, [api]);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  async function choose(next: boolean) {
    setError("");
    try {
      const result = await api.ucapikaCloud("consent", { enabled: next });
      if (result.enabled !== next) throw new Error();
      localStorage.setItem("ucapikaCloud", String(next));
      setEnabled(next);
      await refresh();
    } catch {
      setError("Couldn’t change speech settings. Try again.");
    }
  }
  return { available, enabled, pending, error, refresh, choose };
}
type Route = ReturnType<typeof useSpeechRoute>;

export function SpeechChoice({ route }: { route: Route }) {
  if (!route.available && !route.enabled && !route.error) return null;
  return (
    <section className="uc-card">
      <h2>Ucapika AI</h2>
      <p>
        Transcribe without a download. Audio goes to Groq through Ucapika. For voice notes, Groq
        also summarizes the transcript. Groq may keep data for up to 30 days for safety and
        reliability.
      </p>
      <p>
        Up to 10 minutes a day, shared across this pilot. Undelivered audio stays encrypted on this
        device until you retry or delete it.
      </p>
      {route.enabled && !route.available && (
        <p role="alert">
          Cloud transcription is unavailable. Switch to this device to continue offline.
        </p>
      )}
      <button
        type="button"
        className="uc-button uc-primary"
        onClick={() => void route.choose(!route.enabled)}
        disabled={!route.available && !route.enabled}
      >
        {route.enabled ? "Switch to this device" : "Allow cloud processing"}
      </button>
      {route.error && (
        <p role="alert" className="uc-error">
          {route.error}
        </p>
      )}
    </section>
  );
}

export function PendingRecordings({
  route,
  save,
}: {
  route: Route;
  save: (text: string) => Promise<boolean>;
}) {
  const api = window.electronAPI;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [deleting, setDeleting] = useState("");
  async function run(id: string, action: "transcribe" | "delete" | "export") {
    setBusy(true);
    setMessage("");
    setDeleting("");
    try {
      const result = await api.ucapikaCloud(action, { id, note: true });
      if (result.error === "limit") {
        setMessage("Usage limit reached. Export your recording or try again later.");
        return;
      }
      if (result.error) throw new Error();
      if (action === "transcribe") {
        if (!result.text) throw new Error();
        const text = result.text + (result.summary ? "\n\nSummary\n" + result.summary : "");
        if (!(await save(text))) {
          setMessage("Couldn’t save the note. Your recording is still here.");
          return;
        }
        await api.ucapikaDelivered(id);
      }
      await route.refresh();
    } catch {
      setMessage("Couldn’t complete that action. Try again or export your recording.");
    } finally {
      setBusy(false);
    }
  }
  if (!route.pending.length) return null;
  return (
    <section className="uc-card">
      <h2>Recordings awaiting delivery</h2>
      <p>
        Retry sends the recording to Ucapika AI and saves the result in Notes. Export keeps a WAV
        file on this device.
      </p>
      {route.pending.map((id, i) => (
        <div key={id} className="uc-actions">
          <strong>Recording {i + 1}</strong>
          <button
            type="button"
            className="uc-button"
            disabled={busy || !route.available || !route.enabled}
            onClick={() => void run(id, "transcribe")}
          >
            Retry as note
          </button>
          <button
            type="button"
            className="uc-button"
            disabled={busy}
            onClick={() => void run(id, "export")}
          >
            Export
          </button>
          <button
            type="button"
            className="uc-button"
            disabled={busy}
            onClick={() => (deleting === id ? void run(id, "delete") : setDeleting(id))}
          >
            {deleting === id ? "Confirm deletion" : "Delete"}
          </button>
          {deleting === id && (
            <button type="button" className="uc-button" onClick={() => setDeleting("")}>
              Cancel
            </button>
          )}
        </div>
      ))}
      <p role="status">{busy ? "Working…" : message}</p>
    </section>
  );
}
