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
