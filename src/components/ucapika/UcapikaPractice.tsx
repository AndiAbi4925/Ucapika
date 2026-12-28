import { useCallback, useEffect, useRef, useState } from "react";
import { convertToWav } from "../../utils/audioContainer";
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
  cloud = false,
  onSave,
  onRecoveryChange,
}: {
  micAllowed: boolean;
  speechReady: boolean;
  deviceId: string;
  model: string;
  language?: string;
  onClose: () => void;
  cloud?: boolean;
  onSave?: (text: string) => Promise<boolean>;
  onRecoveryChange?: () => Promise<void>;
}) {
  const api = window.electronAPI;
  const active = useRef<PracticeCapture | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [phase, setPhase] = useState<"idle" | "opening" | "recording" | "transcribing">("idle");
  const [text, setText] = useState("");
  const [hasTranscript, setHasTranscript] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const release = useCallback(
    (capture: PracticeCapture) => {
      if (active.current !== capture) return;
      active.current = null;
      releaseMicrophone(capture);
      if (capture.recorder?.state === "recording") capture.recorder.stop();
      if (cloud) void api.ucapikaCloud("cancel").catch(() => {});
      void api.setUcapikaPracticeActive(capture.id, false).catch(() => {});
    },
    [api, cloud]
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
    setHasTranscript(false);
    setCopied(false);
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
      capture.stream.getAudioTracks?.()[0]?.addEventListener(
        "ended",
        () => {
          if (current() && recorder.state === "recording") recorder.stop();
        },
        { once: true }
      );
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
          const blob = new Blob(chunks, { type: recorder.mimeType });
          if (!current()) return;
          if (isEmptyRecording(blob.size)) {
            fail("No audio was captured. Speak for a few seconds and try again.");
            return;
          }
          const audio = await (cloud ? await convertToWav(blob) : blob).arrayBuffer();
          if (!current()) return;
          if (cloud) {
            const reply = await api.ucapikaCloud("transcribe", { audio });
            if (!current()) return;
            if (!reply.text) {
              void onRecoveryChange?.();
              fail(
                reply.id
                  ? "Couldn’t transcribe. Retry or export the recording in Dictation."
                  : "Check your speech settings and storage, then try again."
              );
              return;
            }
            setHasTranscript(true);
            setText(reply.text);
            release(capture);
            setPhase("idle");
            if (reply.id) await api.ucapikaDelivered(reply.id);
            void onRecoveryChange?.();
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
          setHasTranscript(true);
          setText(transcript);
          release(capture);
          setPhase("idle");
        } catch {
          fail("Couldn’t transcribe the practice recording. Try again.");
        }
      };
      recorder.start();
      if (!cloud) void api.warmWhisperForCapture?.(model).catch(() => {});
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
      <p>
        {cloud
          ? "Ucapika AI will send this recording to Groq for transcription."
          : "Practice stays on this device."}{" "}
        It won’t appear in History.
      </p>
      {!micAllowed && <p>Enable the microphone below to practice.</p>}
      {!speechReady && <p>Download the speech model to practice.</p>}
      <div className="uc-practice-result" role="status">
        {phase === "opening" && "Opening the microphone…"}
        {phase === "recording" && "Listening · up to 20 seconds"}
        {phase === "transcribing" && "Transcribing…"}
        {phase === "idle" &&
          (hasTranscript ? (
            <textarea
              dir="auto"
              aria-label="Practice transcript"
              className="uc-text-input"
              rows={4}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setCopied(false);
              }}
            />
          ) : (
            "Try saying “This is my first dictation with Ucapika.”"
          ))}
      </div>
      {error && (
        <p role="alert" className="uc-error">
          {error}
        </p>
      )}
      <div className="uc-actions">
        {phase === "idle" && text.trim() && (
          <>
            <button
              className="uc-button"
              type="button"
              onClick={async () => {
                try {
                  const result = await api.writeClipboard(text);
                  if (result?.success === false) throw new Error();
                  setCopied(true);
                } catch {
                  setError("Select the text and copy it with your keyboard.");
                }
              }}
            >
              {copied ? "Copied" : "Copy"}
            </button>
            {onSave && (
              <button className="uc-button" type="button" onClick={() => void onSave(text)}>
                Save as note
              </button>
            )}
          </>
        )}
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
