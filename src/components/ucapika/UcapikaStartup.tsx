import { useEffect, useState } from "react";

export function UcapikaStartup() {
  const api = window.electronAPI;
  const [enabled, setEnabled] = useState(false);
  const [needsApproval, setNeedsApproval] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api
      .getAutoStartEnabled?.()
      .then((state) => {
        if (!active) return;
        setEnabled(state.enabled);
        setNeedsApproval(state.requiresApproval);
        setBusy(false);
      })
      .catch(() => {
        if (active) setError("Could not read the system login setting.");
      });
    return () => {
      active = false;
    };
  }, [api]);

  async function changeStartup(next: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await api.setAutoStartEnabled?.(next);
      if (!result?.success) throw new Error("Could not update startup.");
      const state = await api.getAutoStartEnabled?.();
      setEnabled(state?.enabled ?? next);
      setNeedsApproval(state?.requiresApproval ?? false);
    } catch {
      setError("Could not update the system login setting.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className="uc-check">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => void changeStartup(event.target.checked)}
        />
        Launch Ucapika at login
      </label>
      {needsApproval && (
        <button
          className="uc-button"
          type="button"
          onClick={() => void api.openLoginItemsSettings?.()}
        >
          Review login permissions
        </button>
      )}
      {error && (
        <p className="uc-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
