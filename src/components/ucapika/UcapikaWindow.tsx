import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  HelpCircle,
  Copy,
  Home,
  Mic,
  NotebookPen,
  Settings,
  ShieldCheck,
} from "../icons";
import { UCAPIKA_SPEECH_MODEL } from "../../config/ucapikaModels";
import { saveUcapikaDictationNote } from "../../lib/ucapikaNotes";
import wordmark from "../../assets/ucapika-mark.svg";
import speechIllustration from "../../assets/ucapika-speech.svg";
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
import { UcapikaPractice } from "./UcapikaPractice";
import { UcapikaStartup } from "./UcapikaStartup";
import { useSpeechRoute } from "../../hooks/useSpeechRoute";
import { SpeechChoice, PendingRecordings } from "./UcapikaCloud";
import "./ucapika.css";

const isMac = getPlatform() === "darwin";
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const startKey = "onboardingCompleted";
const sections = [
  { label: "Home", Icon: Home },
  { label: "History", Icon: Clock },
  { label: "Notes", Icon: NotebookPen },
  { label: "Vocabulary", Icon: BookOpen },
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
      detail="If local transcription fails, Ucapika can send the recording and vocabulary hints to OpenAI using your API key."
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
  const route = useSpeechRoute();
  const [section, setSection] = useState<Section>("Home");
  const [destination, setDestination] = useState(
    () => localStorage.getItem("ucapikaDestination") || "dictate"
  );
  const hidden = useSettingsStore((state) => state.floatingIconAutoHide);
  const settingsTarget = useRef<"models" | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const practiceButton = useRef<HTMLButtonElement>(null);
  const [showPractice, setShowPractice] = useState(false);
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
  const speechReady = route.enabled ? route.available : models.speech.ready;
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
    if (savingNote.current) return false;
    savingNote.current = true;
    setSaveNoteError("");
    try {
      const id = await saveUcapikaDictationNote(text);
      localStorage.setItem("ucapikaNewestNote", String(id));
      setOpenNoteId(id);
      setNotesVisited(true);
      setSection("Notes");
      return true;
    } catch {
      setSaveNoteError("Couldn’t save this note. Copy the text and try again.");
      return false;
    } finally {
      savingNote.current = false;
    }
  }
  const usesFn = isMac && (!dictationKey || isGlobeLikeHotkey(dictationKey));
  const dictationLabel = usesFn ? "Fn" : dictationKey || "Ctrl + Win";
  const fallback = isMac ? "Alt+Shift+Space" : "Control+Shift+Space";
  const dictationHeading =
    usesFn && activationMode === "tap" && accessAllowed ? "Double-press Fn" : "Dictate anywhere";

  function openSettings(target: typeof settingsTarget.current) {
    settingsTarget.current = target;
    setSection("Settings");
  }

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
          .catch(() => {
            if (active) setAccessAllowed(false);
          });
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
    const openNewest = () => {
      const id = Number(localStorage.getItem("ucapikaNewestNote"));
      if (!id || localStorage.getItem(startKey) !== "true") return;
      void api
        .getNote(id)
        .then((note) => {
          if (!active || !note || note.deleted_at) return;
          setOpenNoteId(id);
          setNotesVisited(true);
          setSection("Notes");
        })
        .catch(() => {});
    };
    openNewest();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "ucapikaNewestNote") openNewest();
    };
    window.addEventListener("storage", onStorage);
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
    const refreshVisible = () => {
      if (!document.hidden) refreshPermissions();
    };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    navigator.mediaDevices?.addEventListener("devicechange", refreshVisible);
    const stop = [
      api.onTranscriptionAdded?.(refreshHistory),
      api.onTranscriptionUpdated?.(refreshHistory),
      api.onTranscriptionDeleted?.(refreshHistory),
      api.onTranscriptionsCleared?.(refreshHistory),
      api.onShowSettings?.(showSettings),
      api.onUcapikaWake?.(refreshPermissions),
    ];
    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
      navigator.mediaDevices?.removeEventListener("devicechange", refreshVisible);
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
    if (section !== "Home") setShowPractice(false);
  }, [section, setTesting]);

  useEffect(() => {
    if (section === "Settings" && settingsTarget.current) {
      canvas.current
        ?.querySelector(`#uc-settings-${settingsTarget.current}`)
        ?.scrollIntoView({ block: "start" });
      settingsTarget.current = null;
    } else {
      canvas.current?.scrollTo({ top: 0 });
    }
  }, [section]);

  async function requestMicrophone() {
    setPermissionError("");
    try {
      const response = await api?.requestMicrophoneAccess?.();
      if (response?.granted) setMicAllowed(true);
      else {
        setMicAllowed(false);
        setPermissionError(
          isMac
            ? "Allow Ucapika in Privacy & Security → Microphone. Reopen Ucapika if needed."
            : "Turn on microphone access for desktop apps in Windows Settings → Privacy & security → Microphone."
        );
        await api?.openMicrophoneSettings?.();
      }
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
    <Card title="Microphone access">
      <div className="uc-permission-row">
        <span className="uc-permission-icon">
          <Mic size={20} aria-hidden="true" />
        </span>
        <div>
          <strong>Voice input</strong>
          <p>Ucapika uses the microphone when you record or test your input.</p>
        </div>
        {micAllowed ? (
          <span className="uc-ready">
            <Check size={16} aria-hidden="true" /> Enabled
          </span>
        ) : (
          <button className="uc-button" type="button" onClick={() => void requestMicrophone()}>
            Enable microphone
          </button>
        )}
      </div>
      {isMac && section === "Settings" && (
        <div className="uc-permission-row">
          <span className="uc-permission-icon">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>
          <div>
            <strong>Accessibility</strong>
            <p>Optional. Allow Ucapika to insert text in the app you’re using.</p>
          </div>
          {accessAllowed ? (
            <span className="uc-ready">
              <Check size={16} aria-hidden="true" /> Enabled
            </span>
          ) : (
            <button className="uc-button" type="button" onClick={() => void requestAccessibility()}>
              Enable Accessibility
            </button>
          )}
        </div>
      )}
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
      {section === "Settings" && (
        <Card
          title="Writing assistance"
          detail="Qwen3.5 2B Q4 · 1.4 GB for cleanup and voice edits."
        >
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
      )}
    </div>
  );

  return (
    <main className="uc-shell" data-platform={isMac ? "mac" : "other"}>
      <aside className="uc-sidebar">
        <div className="uc-wordmark">
          <img src={wordmark} alt="" width={40} height={40} /> Ucapika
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
              <Icon size={20} aria-hidden="true" />
              {label === "Home" ? "Dictation" : label}
            </button>
          ))}
        </nav>
        <span className="uc-local">
          <ShieldCheck size={16} aria-hidden="true" />
          {route.enabled
            ? "Ucapika AI"
            : cloudFallbackEnabled
              ? "Cloud fallback enabled"
              : "On this device"}
        </span>
      </aside>
      <div className="uc-canvas" ref={canvas}>
        {section === "Home" && (
          <>
            <header className="uc-header">
              <h1>Dictation</h1>
              <p>
                {configured
                  ? "Choose where your words go."
                  : "Turn speech into text you can edit, copy or save as a note."}
              </p>
            </header>
            <PendingRecordings route={route} save={saveDictationNote} />
            {!configured && <SpeechChoice route={route} />}
            <section className="uc-hero" aria-labelledby="uc-dictation-heading">
              <div className="uc-hero-copy">
                <h2 id="uc-dictation-heading">
                  {configured ? dictationHeading : "Try a short recording"}
                </h2>
                {configured ? (
                  <p>
                    {usesFn && !accessAllowed ? (
                      <>
                        To use Fn, allow Accessibility in Settings. You can also choose Option +
                        Shift + Space there and copy your text manually.
                      </>
                    ) : usesFn && activationMode === "tap" ? (
                      <>
                        Press <kbd>Fn</kbd> twice to start and once to stop.
                      </>
                    ) : activationMode === "push" ? (
                      <>
                        Hold <kbd>{dictationLabel}</kbd> to speak, then release it.
                      </>
                    ) : (
                      <>
                        Press <kbd>{dictationLabel}</kbd> to start or stop.
                      </>
                    )}
                  </p>
                ) : (
                  <p>
                    {speechReady
                      ? "Say a sentence, then stop to review your words."
                      : route.available
                        ? "Choose Ucapika AI above or download a speech model below for offline use."
                        : "Allow microphone access and choose a speech download below. You can also start with a typed note."}
                  </p>
                )}
                <div className="uc-actions">
                  <button
                    className="uc-button uc-primary"
                    type="button"
                    ref={practiceButton}
                    aria-expanded={showPractice}
                    onClick={() => {
                      if (!micAllowed) {
                        void requestMicrophone();
                        return;
                      }
                      if (!speechReady) {
                        if (configured || route.enabled) openSettings("models");
                        else canvas.current?.querySelector("#uc-setup-speech")?.scrollIntoView();
                        return;
                      }
                      setShowPractice(true);
                    }}
                  >
                    {!micAllowed
                      ? "Allow microphone access"
                      : !speechReady
                        ? "Choose speech recognition"
                        : "Try in practice"}
                  </button>
                  <button
                    className="uc-button"
                    type="button"
                    onClick={() => {
                      if (configured) {
                        openSettings("models");
                        return;
                      }
                      setNotesVisited(true);
                      setSection("Notes");
                    }}
                  >
                    {configured ? "Speech settings" : "Skip to Notes"}
                  </button>
                </div>
              </div>
              <img
                className="uc-hero-art"
                src={speechIllustration}
                alt=""
                width={230}
                height={174}
              />
            </section>
            {showPractice && (
              <UcapikaPractice
                micAllowed={micAllowed}
                speechReady={speechReady}
                cloud={route.enabled}
                onSave={saveDictationNote}
                onRecoveryChange={route.refresh}
                deviceId={selectedMic}
                model={model}
                language={bilingual || language === "auto" ? undefined : language}
                onClose={() => {
                  setShowPractice(false);
                  practiceButton.current?.focus();
                }}
              />
            )}
            {!micAllowed && permissions}
            {saveNoteError && (
              <p role="alert" className="uc-error">
                {saveNoteError}
              </p>
            )}
            {configured ? (
              <>
                <label className="uc-field">
                  When I use the recording shortcut
                  <select
                    value={destination}
                    onChange={(event) => {
                      setDestination(event.target.value);
                      localStorage.setItem("ucapikaDestination", event.target.value);
                    }}
                  >
                    <option value="dictate">
                      {autoPasteEnabled ? "Insert in the focused app" : "Review and copy"}
                    </option>
                    <option value="note">
                      {route.enabled ? "Save a note with a summary" : "Save a note on this device"}
                    </option>
                  </select>
                </label>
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
                <Card
                  title="Edit by voice"
                  detail="Select text, speak an edit, then press the shortcut again to apply it. Use Undo in the writing app to revert it."
                >
                  {editKey ? (
                    <kbd>{editKey}</kbd>
                  ) : (
                    <button type="button" className="uc-button" onClick={() => openSettings(null)}>
                      Set voice-edit shortcut <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </Card>
              </>
            ) : (
              <>
                <div id="uc-setup-speech">{!route.enabled && modelCards}</div>
                <Card title="History" detail="Save text locally for search and export.">
                  {historyPreference}
                </Card>
                <button
                  className="uc-button uc-primary"
                  type="button"
                  disabled={!speechReady || !micAllowed}
                  onClick={() => {
                    if (!accessAllowed) useSettingsStore.getState().setAutoPasteEnabled(false);
                    localStorage.setItem(startKey, "true");
                    setConfigured(true);
                  }}
                >
                  {accessAllowed ? "Finish setup" : "Continue with manual copy"}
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
                      "· twice to start, once to stop"}
                  </span>
                  <HotkeyInput
                    ariaLabel="Change dictation shortcut"
                    value={dictationKey}
                    onChange={(key) => void saveShortcut(key, "dictation")}
                  />
                </div>
                <div className="uc-shortcut">
                  <span>Voice edit</span>
                  <HotkeyInput
                    ariaLabel="Change voice edit shortcut"
                    value={editKey}
                    onChange={(key) => void saveShortcut(key, "edit")}
                  />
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
                <p>
                  {isMac
                    ? "Fn needs Accessibility. If your keyboard doesn’t report Fn or macOS opens Dictation or Emoji, choose another shortcut. Check Keyboard settings for conflicting shortcuts."
                    : "If Windows or another app uses this shortcut, choose another combination."}
                </p>
                {dictationKey !== fallback && (
                  <button
                    type="button"
                    className="uc-button"
                    onClick={() => void saveShortcut(fallback, "dictation")}
                  >
                    Use {isMac ? "Option" : "Ctrl"} + Shift + Space
                  </button>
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
            <div id="uc-settings-models">
              <SpeechChoice route={route} />
              {modelCards}
            </div>
            <details className="uc-advanced">
              <summary>Advanced · Personal API key</summary>
              <SpeechFallbackSettings />
            </details>
            {getPlatform() !== "linux" && api.getAutoStartEnabled && (
              <Card title="Startup">
                <UcapikaStartup />
              </Card>
            )}
            <Card
              title="Privacy and delivery"
              detail="Notes stay on this device. Sync is off. Cloud recordings awaiting delivery can be exported or deleted in Dictation."
            >
              {historyPreference}
              <label className="uc-check">
                <input
                  type="checkbox"
                  checked={!hidden}
                  onChange={(e) =>
                    useSettingsStore.getState().setFloatingIconAutoHide(!e.target.checked)
                  }
                />
                Keep the recorder visible when idle
              </label>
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
                    "Inter and Nunito",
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
