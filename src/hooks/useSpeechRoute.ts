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
      setError("");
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
      if (result.error === "storage") {
        setError(
          "Secure storage is unavailable. Unlock your device and allow access, or use on-device speech."
        );
        return;
      }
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
