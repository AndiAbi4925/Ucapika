import { useEffect, useState } from "react";

// Keep the 1 Hz clock isolated from the audio, delivery and layout owners.
function RecordingClock() {
  const [start] = useState(() => performance.now());
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  return (
    <span className="uc-elapsed" aria-label="Recording time" role="timer">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

export function RecorderStatus({
  recording,
  processing,
  preparing,
}: {
  recording: boolean;
  processing: boolean;
  preparing: boolean;
}) {
  const [summary, setSummary] = useState(false);
  useEffect(() => {
    if (!processing) {
      setSummary(false);
      return;
    }
    return window.electronAPI?.onUcapikaSummary?.(() => setSummary(true));
  }, [processing]);
  if (recording) return <RecordingClock />;
  if (!processing && !preparing) return null;
  return (
    <span role="status" className="uc-transcribing">
      {preparing ? "Opening microphone…" : summary ? "Creating your summary…" : "Transcribing…"}
    </span>
  );
}
