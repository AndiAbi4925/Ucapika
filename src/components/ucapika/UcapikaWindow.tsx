import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  HelpCircle,
  Copy,
  Home,
  NotebookPen,
  Settings,
} from "../icons";
import { UCAPIKA_SPEECH_MODEL } from "../../config/ucapikaModels";
import { saveUcapikaDictationNote } from "../../lib/ucapikaNotes";
import wordmark from "../../assets/ucapika-mark.svg";
import { useControlPanelWindowDrag } from "../../hooks/useControlPanelWindowDrag";
import { useUcapikaMicrophone } from "../../hooks/useUcapikaMicrophone";
import { useUcapikaModels } from "../../hooks/useUcapikaModels";
import { useSettingsStore } from "../../stores/settingsStore";
import { usePolicyStore } from "../../stores/policyStore";
import { isTranscriptionSelectionAllowed } from "../../stores/policyRules";
import type { TranscriptionItem } from "../../types/electron";
import { getPlatform } from "../../utils/platform";
import { isGlobeLikeHotkey } from "../../utils/hotkeys";
import ApiKeyInput from "../ui/ApiKeyInput";
import { HotkeyInput } from "../ui/HotkeyInput";
import { UcapikaDictionary } from "./UcapikaDictionary";
import { UcapikaHistory } from "./UcapikaHistory";
import { UcapikaNotes } from "./UcapikaNotes";
import { UcapikaStartup } from "./UcapikaStartup";
import "./ucapika.css";

const isMac = getPlatform() === "darwin";
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const startKey = "onboardingCompleted";
const sections = [
  { label: "Home", Icon: Home },
  { label: "History", Icon: Clock },
  { label: "Vocabulary", Icon: BookOpen },
  { label: "Notes", Icon: NotebookPen },
  { label: "Settings", Icon: Settings },
  { label: "About", Icon: HelpCircle },
] as const;

type Section = (typeof sections)[number]["label"];

function Card({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <section className="uc-card">
      <h2>{title}</h2>
      {detail && <p>{detail}</p>}
      {children}
    </section>
  );
}

function ModelDownload({
  ready,
  progress,
  error,
  download,
}: {
  ready: boolean;
  progress: number | null;
  error: string;
  download: () => void;
}) {
  if (ready)
    return (
      <span className="uc-ready">
        <Check size={14} /> Ready
      </span>
    );
  if (progress !== null) {
    return (
      <div className="uc-progress" role="status">
        <progress aria-label="Model download" value={progress} max={100} />
        <span>{progress >= 100 ? "Finalizing…" : `${Math.round(progress)}%`}</span>
      </div>
    );
  }
  return (
    <>
      <button className="uc-button" type="button" onClick={download}>
        {error ? "Retry download" : "Download model"}
      </button>
      {error && (
        <p role="alert" className="uc-error">
          {error}
        </p>
      )}
    </>
  );
}

function SpeechFallbackSettings() {
  const enabled = useSettingsStore((state) => state.allowOpenAIFallback);
  const key = useSettingsStore((state) => state.openaiApiKey);
  const allowed = usePolicyStore((state) =>
    isTranscriptionSelectionAllowed(state, { mode: "providers", provider: "openai" })
  );

  function saveKey(value: string) {
    const settings = useSettingsStore.getState();
    if (!value) settings.setAllowOpenAIFallback(false);
    settings.setOpenaiApiKey(value);
  }

  function toggleFallback() {
    if (enabled || (allowed && key)) {
      useSettingsStore.getState().setAllowOpenAIFallback(!enabled);
    }
  }

  return (
    <Card
      title="Cloud speech fallback"
      detail="When enabled, a failed on-device transcription can send that recording to OpenAI using your API key."
    >
      {allowed && <ApiKeyInput apiKey={key} setApiKey={saveKey} label="OpenAI API key" />}
      <button
        className="uc-button"
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={!enabled && (!allowed || !key)}
        onClick={toggleFallback}
      >
        Cloud fallback {enabled ? "on" : "off"}
      </button>
      {!allowed && <p>Cloud transcription is unavailable under this device’s policy.</p>}
    </Card>
  );
}

export function UcapikaWindow() {
  useControlPanelWindowDrag(true);
  const api = window.electronAPI;
  const [section, setSection] = useState<Section>("Home");
  const [notesVisited, setNotesVisited] = useState(false);
  const [openNoteId, setOpenNoteId] = useState<number>();
  const [saveNoteError, setSaveNoteError] = useState("");
  const savingNote = useRef(false);
  const [configured, setConfigured] = useState(() => localStorage.getItem(startKey) === "true");
  const [history, setHistory] = useState<TranscriptionItem[]>([]);
  const [copied, setCopied] = useState<number | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [micAllowed, setMicAllowed] = useState(false);
  const [accessAllowed, setAccessAllowed] = useState(!isMac);
  const [dictationKey, setDictationKey] = useState("");
  const [editKey, setEditKey] = useState("");
  const [shortcutError, setShortcutError] = useState("");
  const [permissionError, setPermissionError] = useState("");
  const model = useSettingsStore((state) => state.whisperModel);
  const language = useSettingsStore((state) => state.preferredLanguage);
  const outputMode = useSettingsStore((state) => state.ucapikaDictationOutputMode);
  const bilingual = useSettingsStore((state) => state.ucapikaBilingual);
  const selectedMic = useSettingsStore((state) => state.selectedMicDeviceId);
  const cleanupEnabled = useSettingsStore((state) => state.useCleanupModel);
  const cloudFallbackEnabled = useSettingsStore((state) => state.allowOpenAIFallback);
  const toneEnabled = useSettingsStore((state) => state.toneStyleEnabled);
  const tone = useSettingsStore((state) => state.toneStyles.other);
  const historyEnabled = useSettingsStore((state) => state.dataRetentionEnabled);
  const autoPasteEnabled = useSettingsStore((state) => state.autoPasteEnabled);
  const activationMode = useSettingsStore((state) => state.activationMode);
  const models = useUcapikaModels(model);
  const mic = useUcapikaMicrophone(selectedMic);
  const setTesting = mic.setTesting;
  const historyPreference = (
    <label className="uc-check">
      <input
        type="checkbox"
        checked={historyEnabled}
        onChange={(event) =>
          useSettingsStore.getState().setDataRetentionEnabled(event.target.checked)
        }
      />
      Save new dictations in local history
    </label>
  );
  async function saveDictationNote(text: string) {
    if (savingNote.current) return;
    savingNote.current = true;
    setSaveNoteError("");
    try {
      setOpenNoteId(await saveUcapikaDictationNote(text));
      setNotesVisited(true);
      setSection("Notes");
    } catch {
      setSaveNoteError("Could not save this note. Your dictation is still in History.");
    } finally {
      savingNote.current = false;
    }
  }
  const dictationLabel =
    isMac && (!dictationKey || isGlobeLikeHotkey(dictationKey))
      ? activationMode === "push"
        ? "Hold Fn"
        : "Fn × 2"
      : dictationKey || "Ctrl + Win";

  useEffect(() => {
    if (!api) return;
    void api.setOnboardingWindowMode?.("restore");
    let active = true;
    const refreshPermissions = () => {
      void api
        .checkMicrophoneAccess?.()
        .then((result) => {
          if (active) setMicAllowed(result.granted);
        })
        .catch(() => {});
      if (isMac) {
        void api
          .checkAccessibilityPermission(true)
          .then((granted) => {
            if (active) setAccessAllowed(granted);
          })
          .catch(() => {});
      }
    };
    const refreshHistory = () => {
      void api
        .getTranscriptions(30)
        .then((rows) => {
          if (active)
            setHistory(rows.filter((row) => row.status === "completed" && row.text.trim()));
        })
        .catch(() => {
          if (active) setHistoryError("Could not load recent dictations.");
        });
    };
    void api.getActiveDictationKey?.().then((key) => {
      if (active) setDictationKey(key || "");
    });
    void api.getVoiceAgentKey?.().then((key) => {
      if (active) setEditKey(key || "");
    });
    refreshPermissions();
    refreshHistory();
    const showSettings = () => {
      if (active) setSection("Settings");
      void api.getPendingSettingsSection?.().catch(() => {});
    };
    void api
      .getPendingSettingsSection?.()
      .then((pending) => {
        if (pending && active) setSection("Settings");
      })
      .catch(() => {});
    const permissionTimer = window.setInterval(refreshPermissions, 1500);
    const stop = [
      api.onTranscriptionAdded?.(refreshHistory),
      api.onTranscriptionUpdated?.(refreshHistory),
      api.onTranscriptionDeleted?.(refreshHistory),
      api.onTranscriptionsCleared?.(refreshHistory),
      api.onShowSettings?.(showSettings),
    ];
    return () => {
      active = false;
      window.clearInterval(permissionTimer);
      stop.forEach((cleanup) => cleanup?.());
    };
  }, [api]);

  useEffect(() => {
    if (!api || !configured) return;
    void api.setOnboardingActive?.(false);
    if (isMac && accessAllowed) api.markMacAccessibilityFeaturesReady?.();
  }, [accessAllowed, api, configured]);

  useEffect(() => {
    setTesting(false);
  }, [section, setTesting]);

  async function requestMicrophone() {
    setPermissionError("");
    try {
      const response = await api?.requestMicrophoneAccess?.();
      if (response?.granted) setMicAllowed(true);
      else if (isMac) await api?.openMicrophoneSettings?.();
    } catch {
      setPermissionError("Open System Settings to enable microphone access.");
    }
  }

  async function requestAccessibility() {
    setPermissionError("");
    try {
      const granted = await api?.promptAccessibilityPermission();
      if (granted) setAccessAllowed(true);
      else await api?.openAccessibilitySettings?.();
    } catch {
      setPermissionError("Open System Settings to enable Accessibility for Ucapika.");
    }
  }

  async function saveShortcut(key: string, target: "dictation" | "edit") {
    setShortcutError("");
    try {
      const result =
        target === "dictation"
          ? await api?.updateHotkey(key)
          : await api?.updateVoiceAgentHotkey?.(key);
      if (!result?.success) throw new Error(result?.message || "That shortcut is unavailable.");
      if (target === "dictation") setDictationKey(key);
      else setEditKey(key);
    } catch (error) {
      setShortcutError(error instanceof Error ? error.message : "Could not save the shortcut.");
    }
  }

  async function copy(row: TranscriptionItem) {
    try {
      await navigator.clipboard.writeText(row.text);
      setCopied(row.id);
    } catch {
      setHistoryError("The clipboard is unavailable.");
    }
  }

  const permissions = (
    <Card
      title="Permissions"
      detail="Ucapika uses your microphone to listen and Accessibility to type at the cursor on Mac."
    >
      <div className="uc-actions">
        <button
          className="uc-button"
          type="button"
          disabled={micAllowed}
          onClick={() => void requestMicrophone()}
        >
          {micAllowed ? "Microphone enabled" : "Enable microphone"}
        </button>
        {isMac && (
          <button
            className="uc-button"
            type="button"
            disabled={accessAllowed}
            onClick={() => void requestAccessibility()}
          >
            {accessAllowed ? "Accessibility enabled" : "Enable Accessibility"}
          </button>
        )}
      </div>
      {permissionError && (
        <p role="alert" className="uc-error">
          {permissionError}
        </p>
      )}
    </Card>
  );

  const modelCards = (
    <div className="uc-grid">
      <Card title="Speech recognition" detail="Transcribe on this device.">
        <label className="uc-field">
          Whisper model
          <select
            value={model}
            disabled={models.speech.progress !== null}
            onChange={(event) => useSettingsStore.getState().setWhisperModel(event.target.value)}
          >
            <option value={UCAPIKA_SPEECH_MODEL}>Turbo Q5 · 574 MB</option>
            <option value="base">Base · 142 MB</option>
            <option value="tiny">Tiny · 75 MB</option>
          </select>
        </label>
        <ModelDownload {...models.speech} download={() => void models.downloadSpeech()} />
      </Card>
      <Card title="Writing assistance" detail="Qwen3.5 2B Q4 · 1.4 GB for cleanup and voice edits.">
        <ModelDownload {...models.text} download={() => void models.downloadText()} />
        {models.text.ready && (
          <div className="uc-check">
            <button
              className="uc-button"
              type="button"
              role="switch"
              aria-checked={cleanupEnabled}
              onClick={() => useSettingsStore.getState().setUseCleanupModel(!cleanupEnabled)}
            >
              Clean up dictation {cleanupEnabled ? "on" : "off"}
            </button>
          </div>
        )}
      </Card>
    </div>
  );

  return (
    <main className="uc-shell" data-platform={isMac ? "mac" : "other"}>
      <aside className="uc-sidebar">
        <div className="uc-wordmark">
          <img src={wordmark} alt="" width={28} height={28} /> Ucapika
        </div>
        <nav aria-label="Primary">
          {sections.map(({ label, Icon }) => (
            <button
              type="button"
              key={label}
              aria-current={section === label ? "page" : undefined}
              onClick={() => {
                if (label === "Notes") setNotesVisited(true);
                setSection(label);
              }}
            >
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
        <span className="uc-local">
          <span /> {cloudFallbackEnabled ? "Local with cloud fallback" : "On-device processing"}
        </span>
      </aside>
      <div className="uc-canvas">
        {section === "Home" && (
          <>
            <header className="uc-header">
              <h1>{configured ? "Dictation" : "Set up dictation"}</h1>
              <p>
                {configured
                  ? "Speak wherever you write."
                  : "Download a speech model and enable microphone access to begin."}
              </p>
            </header>
            {configured ? (
              <>
                <div className="uc-grid">
                  <Card
                    title="Dictate anywhere"
                    detail="Start and stop recording from the app you’re writing in."
                  >
                    <kbd>{dictationLabel}</kbd>
                  </Card>
                  <Card
                    title="Edit by voice"
                    detail="Select text and speak your edit. Press the shortcut again to apply it. Undo in the writing app."
                  >
                    {editKey ? (
                      <kbd>{editKey}</kbd>
                    ) : (
                      <button
                        type="button"
                        className="uc-button"
                        onClick={() => setSection("Settings")}
                      >
                        Set voice-edit shortcut <ChevronRight size={14} />
                      </button>
                    )}
                  </Card>
                </div>
                <section className="uc-history">
                  <h2>Recent dictations</h2>
                  {historyError && <p role="alert">{historyError}</p>}
                  {!history.length && (
                    <p>
                      {historyEnabled
                        ? "Your saved dictations will appear here."
                        : "History is off for new dictations."}
                    </p>
                  )}
                  {history.slice(0, 5).map((row) => (
                    <article key={row.id} className="uc-history-row">
                      <div>
                        <time dateTime={row.timestamp}>
                          {Number.isFinite(Date.parse(row.timestamp))
                            ? dateTime.format(new Date(row.timestamp))
                            : ""}
                        </time>
                        <p>{row.text}</p>
                      </div>
                      <button
                        type="button"
                        className="uc-copy"
                        aria-label="Copy dictation"
                        onClick={() => void copy(row)}
                      >
                        {copied === row.id ? <Check size={16} /> : <Copy size={16} />}
                      </button>
                    </article>
                  ))}
                  <button className="uc-button" type="button" onClick={() => setSection("History")}>
                    Open history <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </section>
              </>
            ) : (
              <>
                {permissions}
                {modelCards}
                <Card title="History" detail="Save text locally for search and export.">
                  {historyPreference}
                </Card>
                <button
                  className="uc-button uc-primary"
                  type="button"
                  disabled={!models.speech.ready || !micAllowed || !accessAllowed}
                  onClick={() => {
                    if (models.text.ready) useSettingsStore.getState().setUseCleanupModel(true);
                    localStorage.setItem(startKey, "true");
                    setConfigured(true);
                  }}
                >
                  Finish setup
                </button>
              </>
            )}
          </>
        )}
        {section === "Vocabulary" && <UcapikaDictionary />}
        {section === "History" && (
          <>
            {saveNoteError && (
              <p className="uc-error" role="alert">
                {saveNoteError}
              </p>
            )}
            <UcapikaHistory recordingEnabled={historyEnabled} onSaveAsNote={saveDictationNote} />
          </>
        )}
        {notesVisited && (
          <div hidden={section !== "Notes"}>
            <UcapikaNotes openNoteId={openNoteId} />
          </div>
        )}
        {section === "Settings" && (
          <>
            <header className="uc-header">
              <h1>Settings</h1>
            </header>
            <div className="uc-grid">
              <Card title="Shortcuts">
                <div className="uc-shortcut">
                  <span>
                    Dictation{" "}
                    {isMac &&
                      isGlobeLikeHotkey(dictationKey) &&
                      activationMode === "tap" &&
                      "· press twice"}
                  </span>
                  <HotkeyInput
                    value={dictationKey}
                    onChange={(key) => void saveShortcut(key, "dictation")}
                  />
                </div>
                <div className="uc-shortcut">
                  <span>Voice edit</span>
                  <HotkeyInput value={editKey} onChange={(key) => void saveShortcut(key, "edit")} />
                </div>
                <label className="uc-field">
                  Recording shortcut behavior
                  <select
                    value={activationMode}
                    onChange={(event) =>
                      useSettingsStore
                        .getState()
                        .setActivationMode(event.target.value === "push" ? "push" : "tap")
                    }
                  >
                    <option value="tap">Toggle recording</option>
                    <option value="push">Hold to talk</option>
                  </select>
                </label>
                {isMac && (
                  <p>
                    For Fn × 2, set the Globe/Fn key action to Do Nothing in macOS Keyboard settings
                    if system dictation opens.
                  </p>
                )}
                {shortcutError && (
                  <p role="alert" className="uc-error">
                    {shortcutError}
                  </p>
                )}
              </Card>
              <Card title="Microphone">
                <label className="uc-field">
                  Input device
                  <select
                    value={selectedMic}
                    onChange={(event) => {
                      const id = event.target.value;
                      const state = useSettingsStore.getState();
                      state.setSelectedMicDevice(
                        id,
                        mic.devices.find((device) => device.deviceId === id)?.label || ""
                      );
                      state.setMicrophoneSelectionMode(id ? "specific" : "system");
                    }}
                  >
                    <option value="">System default</option>
                    {mic.devices
                      .filter((device) => device.deviceId && device.deviceId !== "default")
                      .map((device, i) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {device.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="uc-progress">
                  <meter aria-label="Microphone input level" min={0} max={1} value={mic.level} />
                  <button
                    className="uc-button"
                    type="button"
                    onClick={() => mic.setTesting(!mic.testing)}
                  >
                    {mic.testing ? "Stop test" : "Test input"}
                  </button>
                </div>
                {mic.error && (
                  <p role="alert" className="uc-error">
                    {mic.error}
                  </p>
                )}
              </Card>
            </div>
            {modelCards}
            <SpeechFallbackSettings />
            {getPlatform() !== "linux" && api.getAutoStartEnabled && (
              <Card title="Startup">
                <UcapikaStartup />
              </Card>
            )}
            <Card title="Privacy and delivery" detail="Ucapika discards audio after processing.">
              {historyPreference}
              <label className="uc-check">
                <input
                  type="checkbox"
                  checked={autoPasteEnabled}
                  onChange={(event) =>
                    useSettingsStore.getState().setAutoPasteEnabled(event.target.checked)
                  }
                />
                Insert results automatically
              </label>
              <p>Turn off automatic insertion to review and copy results from the popup.</p>
            </Card>
            <Card title="Dictation output">
              <label className="uc-field">
                Output mode
                <select
                  value={outputMode}
                  onChange={(event) =>
                    useSettingsStore
                      .getState()
                      .setUcapikaDictationOutputMode(
                        event.target.value === "verbatim" ? "verbatim" : "clean"
                      )
                  }
                >
                  <option value="clean">Clean</option>
                  <option value="verbatim">Verbatim</option>
                </select>
              </label>
              <p>
                {outputMode === "verbatim"
                  ? "Use the speech recognizer’s original output."
                  : "Tidy punctuation and casing. Enable the local writing model for fuller cleanup."}
              </p>
              <label className="uc-field">
                Tone
                <select
                  disabled={outputMode === "verbatim" || !cleanupEnabled}
                  value={toneEnabled ? tone : "neutral"}
                  onChange={(event) => {
                    const state = useSettingsStore.getState();
                    const next = event.target.value;
                    state.setToneStyleEnabled(next !== "neutral");
                    if (next === "formal" || next === "casual") {
                      state.setToneStyles({ personal: next, work: next, email: next, other: next });
                    }
                  }}
                >
                  <option value="neutral">Neutral</option>
                  <option value="formal">Formal</option>
                  <option value="casual">Casual</option>
                </select>
              </label>
            </Card>
            <Card title="Dictation language">
              <label className="uc-field">
                {bilingual ? "Primary language for formatting" : "Language"}
                <select
                  value={language}
                  onChange={(event) =>
                    useSettingsStore.getState().setPreferredLanguage(event.target.value)
                  }
                >
                  <option value="auto">Automatic</option>
                  <option value="en">English</option>
                  <option value="id">Indonesian</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                  <option value="ja">Japanese</option>
                  <option value="zh">Chinese</option>
                </select>
              </label>
              <label className="uc-check">
                <input
                  type="checkbox"
                  checked={bilingual}
                  onChange={(event) =>
                    useSettingsStore.getState().setUcapikaBilingual(event.target.checked)
                  }
                />
                Allow English and Indonesian in one dictation
              </label>
            </Card>
            {permissions}
          </>
        )}
        {section === "About" && (
          <>
            <header className="uc-header">
              <h1>About Ucapika</h1>
              <p>Desktop dictation and voice editing.</p>
            </header>
            <Card title="Open-source licenses">
              <ul className="uc-licenses">
                {[
                  [
                    "OpenWhispr",
                    "MIT",
                    "https://github.com/OpenWhispr/openwhispr/blob/main/LICENSE",
                  ],
                  [
                    "Whisper weights and runtime",
                    "MIT",
                    "https://github.com/openai/whisper/blob/main/LICENSE",
                  ],
                  [
                    "Qwen3.5 2B model",
                    "Apache 2.0",
                    "https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE",
                  ],
                  ["llama.cpp", "MIT", "https://github.com/ggml-org/llama.cpp/blob/master/LICENSE"],
                  ["FFmpeg", "LGPL 2.1 or later", "https://ffmpeg.org/legal.html"],
                  ["LAME", "LGPL 2.0 or later", "https://lame.sourceforge.io/"],
                  ["Opus", "BSD 3-Clause", "https://opus-codec.org/license/"],
                  [
                    "Silero VAD",
                    "MIT",
                    "https://github.com/snakers4/silero-vad/blob/master/LICENSE",
                  ],
                  ["Electron", "MIT", "https://github.com/electron/electron/blob/main/LICENSE"],
                  [
                    "Inter and Instrument Serif",
                    "SIL Open Font License 1.1",
                    "https://openfontlicense.org/open-font-license-official-text/",
                  ],
                ].map(([name, license, link]) => (
                  <li key={name}>
                    <button type="button" onClick={() => void api?.openExternal?.(link)}>
                      {name}
                    </button>
                    <span>{license}</span>
                  </li>
                ))}
              </ul>
              <p>Based on OpenWhispr. Copyright © 2024 OpenWhispr Team.</p>
              <p>
                Model weights are downloaded separately. The MIT and Apache licenses require
                preserving applicable notices on redistribution.
              </p>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
