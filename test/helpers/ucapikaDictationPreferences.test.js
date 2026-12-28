const test = require("node:test");
const assert = require("node:assert/strict");
const {
  addTeardown,
  createRendererServer,
  installBrowserGlobals,
} = require("../lib/rendererTestHarness");

const INDONESIAN = "Tolong kirim revised deck ke Kak Dara hari Kamis, eh Jumat jam tiga.";
const CORRECTED = "Tolong kirim revised deck ke Kak Dara hari Jumat jam 3.";

test("recorded settings stay fixed from activation through local Whisper and cleanup", async (t) => {
  const stt = [];
  const cleanup = [];
  let cleaned = CORRECTED;
  const { storage } = installBrowserGlobals(t, {
    initialStorage: { ucapikaDictationOutputMode: "unknown" },
    window: {
      electronAPI: {
        product: "ucapika",
        transcribeLocalWhisper: async (_audio, options) => {
          stt.push(options);
          return { success: true, text: INDONESIAN };
        },
        checkLocalReasoningAvailable: async () => true,
        processLocalReasoning: async (prompt, _model, _agent, config) => {
          cleanup.push({ prompt, system: config.systemPrompt });
          return { success: true, text: cleaned };
        },
      },
    },
  });
  const vite = await createRendererServer(t, {
    mockModules: {
      "/utils/logger":
        "export default { debug() {}, info() {}, warn() {}, error() {}, logReasoning() {} };",
    },
  });
  const { default: AudioManager } = await vite.ssrLoadModule("/helpers/audioManager.js");
  const { default: reasoning } = await vite.ssrLoadModule("/services/ReasoningService.ts");
  const { useSettingsStore } = await vite.ssrLoadModule("/stores/settingsStore.ts");
  const { usePolicyStore } = await vite.ssrLoadModule("/stores/policyStore.ts");
  addTeardown(t, () => reasoning.destroy());
  usePolicyStore.setState({ status: "unmanaged", policy: null });
  const settings = useSettingsStore.getState();
  assert.equal(settings.ucapikaDictationOutputMode, "clean");
  settings.setPreferredLanguage("id");
  settings.setUcapikaBilingual(true);
  settings.setUseCleanupModel(true);

  const manager = Object.assign(Object.create(AudioManager.prototype), {
    isRecordingAllowedByPolicy: () => true,
    preparedMicCapture: { take: async () => null },
    getAudioConstraints: async () => ({}),
    _acquireCaptureStream: async () => ({ getAudioTracks: () => [] }),
    _startPcmTap: () => null,
    _startRecordingSpool: () => null,
    _runsLocalPreview: () => false,
    createBatchRecorder() {},
    beginMicRecovery() {},
    onError: ({ description }) => assert.fail(description),
  });
  const decode = () => manager.processWithLocalWhisper(new Blob(["synthetic audio"]));

  assert.equal(await manager.startRecording(), true);
  settings.setPreferredLanguage("en");
  settings.setUcapikaBilingual(false);
  settings.setUcapikaDictationOutputMode("verbatim");
  settings.setUseCleanupModel(false);
  const first = await decode();

  assert.equal(storage.getItem("ucapikaBilingual"), "false");
  assert.equal(storage.getItem("ucapikaDictationOutputMode"), "verbatim");
  assert.equal(stt[0].language, undefined, "the bilingual take still uses ASR auto detection");
  assert.equal(first.text, CORRECTED);
  assert.equal(first.rawText, INDONESIAN);
  assert.deepEqual(manager._takePendingResultExtras(), { dictationOutputMode: "clean" });
  assert.match(cleanup[0].prompt, /<transcript>/);
  assert.match(cleanup[0].system, /Preserve every language spoken/);
  assert.match(cleanup[0].system, /Indonesian conventions/);

  manager.isRecording = false;
  assert.equal(await manager.startRecording(), true);
  const second = await decode();
  assert.equal(stt[1].language, "en");
  assert.equal(second.text, INDONESIAN);
  assert.equal(cleanup.length, 1);
  assert.deepEqual(manager._takePendingResultExtras(), { dictationOutputMode: "verbatim" });

  manager.setVoiceAgentRequested(true);
  assert.equal(manager.isUcapikaVerbatim(), false);
  manager.setVoiceAgentRequested(false);
  manager.setTranslationRequested(true);
  assert.equal(manager.isUcapikaVerbatim(), false);
  manager.setTranslationRequested(false);

  manager.isRecording = false;
  settings.setPreferredLanguage("id");
  settings.setUcapikaDictationOutputMode("clean");
  settings.setUseCleanupModel(true);
  cleaned = CORRECTED.replace("Jumat", "Sabtu");
  assert.equal(await manager.startRecording(), true);
  assert.equal((await decode()).text, INDONESIAN);
  assert.deepEqual(manager._takePendingResultExtras(), {
    dictationOutputMode: "clean",
    requiresTextReview: true,
    reviewReason: "cleanup-integrity",
  });
  assert.deepEqual(manager._takePendingResultExtras(), { dictationOutputMode: "clean" });
});

test("a consented take uses the captured note destination, stops on provider failure and cancels cleanly", async (t) => {
  const { storage } = installBrowserGlobals(t, {
    initialStorage: { ucapikaDestination: "note", ucapikaCloud: "true" },
    window: { electronAPI: { product: "ucapika" } },
  });
  const vite = await createRendererServer(t, {
    mockModules: {
      "/utils/logger": "export default { debug() {}, info() {}, warn() {}, error() {} };",
    },
  });
  const { default: AudioManager } = await vite.ssrLoadModule("/helpers/audioManager.js");
  const { default: reasoning } = await vite.ssrLoadModule("/services/ReasoningService.ts");
  addTeardown(t, () => reasoning.destroy());
  const { usePolicyStore } = await vite.ssrLoadModule("/stores/policyStore.ts");
  const { useSettingsStore } = await vite.ssrLoadModule("/stores/settingsStore.ts");
  usePolicyStore.setState({ status: "unmanaged", policy: null });
  const results = [],
    errors = [],
    calls = [];
  const manager = Object.assign(Object.create(AudioManager.prototype), {
    isProcessing: true,
    _completeActivationCapture: async () => {},
    _recordDictationCompleted: () => {},
    _requestStreamingCancellation: () => {},
    onTranscriptionComplete: (result) => results.push(result),
    onError: (error) => errors.push(error),
  });
  manager._ucapikaTakePreferences = manager.captureUcapikaTakePreferences(
    useSettingsStore.getState()
  );
  storage.setItem("ucapikaDestination", "dictate");
  const audio = new Blob(["synthetic"]);
  const run = () => manager.processAudio(audio, { rawWav: audio });
  globalThis.window.electronAPI.ucapikaCloud = async (action, data) => {
    calls.push({ action, data });
    return { id: "test", text: INDONESIAN, summary: "Ringkasan." };
  };
  await run();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.note, true);
  assert.equal(results[0].saveAsLocalNote, true);
  assert.equal(results[0].summary, "Ringkasan.");
  assert.equal(results[0].recoveryId, "test");
  manager.isProcessing = true;
  globalThis.window.electronAPI.ucapikaCloud = async () => ({ error: "offline", id: "failed" });
  await run();
  assert.equal(results.length, 1);
  assert.match(errors[0].description, /retry/);
  assert.equal(manager.isProcessing, false);
  manager.isProcessing = true;
  let release;
  const started = new Promise((resolve) => {
    globalThis.window.electronAPI.ucapikaCloud = async (action) => {
      if (action === "cancel") {
        release({ text: "stale" });
        return {};
      }
      resolve();
      return new Promise((done) => {
        release = done;
      });
    };
  });
  const pending = run();
  await started;
  manager.cancelProcessing();
  await pending;
  assert.equal(results.length, 1);
  assert.equal(errors.length, 1);
});
