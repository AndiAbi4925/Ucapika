import { useCallback, useEffect, useRef, useState } from "react";
import { isEmptyRecording } from "../../helpers/recordingGuard";

const MAX_PRACTICE_MS = 20_000;

type PracticeCapture = {
  id: string;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: number;
};

function releaseMicrophone(capture: PracticeCapture) {
  window.clearTimeout(capture.timer);
  capture.stream?.getTracks().forEach((track) => track.stop());
}

export function UcapikaPractice({
  micAllowed,
  speechReady,
  deviceId,
  model,
  language,
  onClose,
}: {
  micAllowed: boolean;
  speechReady: boolean;
  deviceId: string;
  model: string;
  language?: string;
  onClose: () => void;
}) {
  const api = window.electronAPI;
  const active = useRef<PracticeCapture | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [phase, setPhase] = useState<"idle" | "opening" | "recording" | "transcribing">("idle");
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  const release = useCallback(
    (capture: PracticeCapture) => {
      if (active.current !== capture) return;
      active.current = null;
      releaseMicrophone(capture);
      void api.setUcapikaPracticeActive(capture.id, false).catch(() => {});
    },
    [api]
  );

  useEffect(() => {
    heading.current?.focus();
    const unsubscribe = api.onUcapikaPracticeDismissed((id) => {
      if (active.current?.id === id) {
        release(active.current);
        setPhase("idle");
      }
    });
    return () => {
      unsubscribe();
      if (active.current) release(active.current);
    };
  }, [api, release]);

  async function record() {
    if (active.current || !micAllowed || !speechReady) return;
    const capture: PracticeCapture = { id: crypto.randomUUID() };
    active.current = capture;
    setText("");
    setError("");
    setPhase("opening");
    const current = () => active.current === capture;
    const fail = (message: string) => {
      if (!current()) return;
      release(capture);
      setError(message);
      setPhase("idle");
    };

    try {
      const reserved = await api.setUcapikaPracticeActive(capture.id, true);
      if (!current()) return;
      if (!reserved) {
        fail("Finish any active dictation, then try practice again.");
        return;
      }
      capture.stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      if (!current()) {
        releaseMicrophone(capture);
        return;
      }
      const recorder = new MediaRecorder(capture.stream);
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => {
        if (current() && data.size > 0) chunks.push(data);
      };
      recorder.onerror = () => fail("The microphone stopped. Check the input and try again.");
      recorder.onstop = async () => {
        if (!current()) return;
        releaseMicrophone(capture);
        setPhase("transcribing");
        try {
          const audio = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
          if (!current()) return;
          if (isEmptyRecording(audio.byteLength)) {
            fail("No audio was captured. Speak for a few seconds and try again.");
            return;
          }
          const result = await api.transcribeLocalWhisper(audio, {
            model,
            language,
            practiceId: capture.id,
          });
          if (!current()) return;
          if (
            !result.success &&
            result.error !== "no_audio_data" &&
            result.message !== "No audio detected"
          ) {
            fail("Couldn’t transcribe on this device. Check your speech model in Settings.");
            return;
          }
          const transcript = typeof result.text === "string" ? result.text.trim() : "";
          if (!transcript) {
            fail("No speech was detected. Speak for a few seconds and try again.");
            return;
          }
          setText(transcript);
          release(capture);
          setPhase("idle");
        } catch {
          fail("Couldn’t transcribe the practice recording. Try again.");
        }
      };
      recorder.start();
      capture.timer = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, MAX_PRACTICE_MS);
      setPhase("recording");
    } catch {
      fail("Couldn’t open the microphone. Check your permission and selected input.");
    }
  }

  function cancel() {
    if (active.current) release(active.current);
    setPhase("idle");
  }

  return (
    <section className="uc-card" aria-labelledby="uc-practice-heading">
      <h2 id="uc-practice-heading" ref={heading} tabIndex={-1}>
        Practice dictation
      </h2>
      <p>Try a short recording here. It stays on this device and won’t be added to History.</p>
      {!micAllowed && <p>Enable the microphone below to practice.</p>}
      {!speechReady && <p>Download the speech model to practice.</p>}
      <div className="uc-practice-result" role="status">
        {phase === "opening" && "Opening the microphone…"}
        {phase === "recording" && "Listening · up to 20 seconds"}
        {phase === "transcribing" && "Transcribing on this device…"}
        {phase === "idle" && (text || "Try saying: This is my first dictation with Ucapika.")}
      </div>
      {error && (
        <p role="alert" className="uc-error">
          {error}
        </p>
      )}
      <div className="uc-actions">
        {phase === "idle" && (
          <button
            type="button"
            className="uc-button uc-primary"
            disabled={!micAllowed || !speechReady}
            onClick={() => void record()}
          >
            {text ? "Record again" : "Start practice recording"}
          </button>
        )}
        {phase === "recording" && (
          <button
            type="button"
            className="uc-button uc-primary"
            onClick={() => {
              const recorder = active.current?.recorder;
              if (recorder?.state === "recording") recorder.stop();
            }}
          >
            Finish recording
          </button>
        )}
        <button type="button" className="uc-button" onClick={phase === "idle" ? onClose : cancel}>
          {phase === "idle" ? "Close practice" : "Cancel recording"}
        </button>
      </div>
    </section>
  );
}
