// Run against a freshly packaged executable with playwright-core in NODE_PATH.
// Optional WAV must be synthetic and non-sensitive. No physical mic or paste.
const { chromium } = require("playwright-core");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { setTimeout: delay } = require("node:timers/promises");
const { once } = require("node:events");
const [target, out, input, tiny] = process.argv.slice(2);
const testPilot = input === "--pilot-test";
const languageTest = input === "--languages";
const latencyTest = input === "--latency";
const trayTest = input === "--tray-test";
const noteTest = input === "--local-note";
const wav = testPilot || languageTest || latencyTest || trayTest || noteTest ? null : input;
if ((latencyTest || noteTest) && (!tiny || !process.argv[6])) {
  throw new Error(
    "Pass --latency or --local-note, then /path/to/ggml-tiny.bin /path/to/synthetic.wav"
  );
}
let pilot;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ucapika-bench-"));
const profile = path.join(scratch, "profile");
for (const name of ["profile", "models", "whisper-models", "parakeet-models", "diarization-models"])
  fs.mkdirSync(path.join(scratch, name));
if (tiny && !testPilot)
  fs.copyFileSync(
    tiny,
    path.join(
      scratch,
      "whisper-models",
      languageTest ? "ggml-large-v3-turbo-q5_0.bin" : "ggml-tiny.bin"
    )
  );
fs.mkdirSync(out, { recursive: true });
const stats = { platform: process.platform, requests: 0 };
function sample(pid) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,%cpu=,rss="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const tree = new Set([pid]);
  for (let i = 0; i < 5; i++)
    for (const [child, parent] of rows) if (tree.has(parent)) tree.add(child);
  const group = rows.filter(([id]) => tree.has(id));
  return { cpu: group.reduce((a, r) => a + r[2], 0), rssKiB: group.reduce((a, r) => a + r[3], 0) };
}
async function bench(relaunch = false) {
  fs.rmSync(path.join(profile, "DevToolsActivePort"), { force: true });
  if (testPilot) pilot = await require("./smoke-guest-recovery.cjs").fixture();
  const epoch = Date.now();
  const start = performance.now();
  const child = spawn(
    path.resolve(target),
    [
      "--user-data-dir=" + profile,
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
      ...(latencyTest
        ? []
        : ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]),
      ...(wav ? ["--use-file-for-fake-audio-capture=" + path.resolve(wav)] : []),
    ],
    {
      cwd: scratch,
      stdio: "ignore",
      env: {
        ...process.env,
        OPENWHISPR_CACHE_ROOT: scratch,
        OPENWHISPR_CHANNEL: "production",
        UCAPIKA_ENABLE_UPDATES: "0",
        UCAPIKA_PRIVATE_PILOT: "0",
        UCAPIKA_GUEST_TOKEN: "",
        UCAPIKA_GOOGLE_CLIENT_ID: "",
        ...pilot?.env,
        OPENAI_API_KEY: "",
        OPENWHISPR_API_KEY: "",
      },
    }
  );
  const exited = once(child, "exit");
  try {
    const file = path.join(profile, "DevToolsActivePort");
    while (!fs.existsSync(file) && performance.now() - start < 30000 && child.exitCode === null)
      await delay(30);
    const port = fs.readFileSync(file, "utf8").split("\n")[0];
    stats.portMs = Math.round(performance.now() - start);
    const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const context = browser.contexts()[0];
    context.on("request", (r) => {
      if (/^https?:/.test(r.url())) stats.requests++;
    });
    if (relaunch) {
      const assert = require("node:assert/strict");
      await delay(2400);
      assert.ok(!context.pages().some((p) => p.url().includes("panel=true")), "unexpected panel");
      const recorder = context.pages()[0];
      await recorder.locator(".voice-pill-control").waitFor({ state: "attached", timeout: 5000 });
      const state = await recorder.evaluate(async () => ({
        configured: localStorage.getItem("onboardingCompleted") === "true",
        trusted: await window.electronAPI.checkAccessibilityPermission(true),
        visible: document.visibilityState,
        hotkey: await window.electronAPI.getActiveDictationKey(),
      }));
      const children = execFileSync("ps", ["-axo", "ppid=,comm="], { encoding: "utf8" });
      stats.tray = {
        ...state,
        listener: children.split("\n").some((line) => {
          const [parent, ...name] = line.trim().split(/\s+/);
          return Number(parent) === child.pid && name.join(" ").endsWith("macos-globe-listener");
        }),
      };
      assert.equal(state.configured, true);
      assert.equal(state.visible, "visible", "pinned recorder stayed hidden after tray launch");
      if (process.platform === "darwin" && state.trusted)
        assert.ok(stats.tray.listener, "missing Fn listener");
      return;
    }
    let panel;
    while (
      !(panel = context.pages().find((p) => p.url().includes("panel=true"))) &&
      performance.now() - start < 40000
    )
      await delay(30);
    panel.setDefaultTimeout(8000);
    await panel.locator("nav[aria-label=Primary]").waitFor();
    stats.startMs = Math.round(performance.now() - start);
    const shot = async (name) => panel.screenshot({ path: path.join(out, name + ".png") });
    if (trayTest || noteTest) {
      const nav = panel.locator("nav[aria-label=Primary]");
      await nav.getByText("Settings", { exact: true }).click();
      await panel.getByLabel("Whisper model").selectOption("tiny");
      await panel.getByLabel("Insert results automatically").uncheck();
      await panel.getByLabel("Keep the recorder visible when idle").check();
      await nav.getByText("Dictation", { exact: true }).click();
      await panel.getByRole("button", { name: /Finish setup|Continue with manual copy/ }).click();
      await panel.getByLabel("When I use the recording shortcut").selectOption("note");
      if (noteTest) {
        const assert = require("node:assert/strict");
        const recorder = context
          .pages()
          .find((p) => p !== panel && !p.url().includes("agent=true"));
        recorder.setDefaultTimeout(30000);
        await recorder.locator(".voice-pill-control").waitFor();
        await recorder.evaluate(async (sample) => {
          if (
            localStorage.ucapikaCloud === "true" ||
            localStorage.ucapikaDestination !== "note" ||
            localStorage.autoPasteEnabled !== "false" ||
            localStorage.whisperModel !== "tiny"
          ) {
            throw new Error("Expected an offline Tiny note with automatic insertion off");
          }
          const graph = new AudioContext();
          const source = graph.createBufferSource();
          source.buffer = await graph.decodeAudioData(Uint8Array.fromBase64(sample).buffer);
          source.loop = true;
          const sink = graph.createMediaStreamDestination();
          source.connect(sink);
          await graph.resume();
          let started = false;
          navigator.mediaDevices.getUserMedia = async () => {
            if (!started) source.start();
            started = true;
            return sink.stream.clone();
          };
        }, fs.readFileSync(process.argv[6]).toString("base64"));
        await delay(1000);
        const running = () =>
          recorder.evaluate(async () => (await window.electronAPI.whisperServerStatus()).running);
        stats.beforeCapture = await running();
        await recorder.locator(".voice-pill-control").click();
        await recorder.getByRole("timer").waitFor();
        await delay(5100);
        stats.duringCapture = await running();
        // Measure inside the renderer so Playwright's retry backoff cannot
        // round two different latencies to the same polling interval.
        const stop = recorder.getByLabel("Stop recording");
        const roundTrip = performance.now();
        stats.stopToSavedMs = await stop.evaluate(
          (button) =>
            new Promise((resolve, reject) => {
              const saved = () =>
                document.body.innerText.includes("Your recording has been saved.");
              if (saved()) throw new Error("Stale notification before Stop");
              const observer = new MutationObserver(() => {
                if (!saved()) return;
                observer.disconnect();
                clearTimeout(timer);
                resolve(Math.round(performance.now() - clicked));
              });
              const timer = setTimeout(() => {
                observer.disconnect();
                reject(new Error("No saved confirmation"));
              }, 30000);
              observer.observe(document.body, {
                subtree: true,
                childList: true,
                characterData: true,
              });
              const clicked = performance.now();
              button.click();
            })
        );
        stats.roundTripMs = Math.round(performance.now() - roundTrip);
        assert.ok(Number.isFinite(stats.stopToSavedMs));
        const editor = panel.locator(".uc-notes-editor textarea");
        await editor.waitFor();
        stats.chars = (await editor.inputValue()).trim().length;
        assert.ok(stats.chars > 0);
        assert.equal(stats.requests, 0);
        return;
      }
      await panel.evaluate(() => window.electronAPI.notifyStartMinimizedChanged(true));
      await delay(1200);
      return;
    }
    if (latencyTest) {
      // Keep the bytes fixed across processes. Separate first inference from
      // warm requests, and renderer load from Playwright's visibility polling.
      await delay(500);
      stats.windows = await Promise.all(
        context.pages().map((page) =>
          page.evaluate((epoch) => {
            const nav = performance.getEntriesByType("navigation")[0];
            const paint = performance.getEntriesByName("first-contentful-paint")[0];
            const relative = (t) => (t ? Math.round(performance.timeOrigin - epoch + t) : null);
            return {
              panel: location.search.includes("panel=true"),
              navigation: Math.round(performance.timeOrigin - epoch),
              loaded: relative(nav?.loadEventEnd),
              paint: relative(paint?.startTime),
            };
          }, epoch)
        )
      );
      stats.permissions = await panel.evaluate(async () => ({
        microphone: (await window.electronAPI.checkMicrophoneAccess()).status,
        accessibility: await window.electronAPI.checkAccessibilityPermission(true),
      }));
      stats.transcriptions = await panel.evaluate(async (encoded) => {
        const audio = Uint8Array.fromBase64(encoded).buffer;
        const results = [];
        let reference;
        for (let i = 0; i < 4; i++) {
          const from = performance.now();
          const reply = await window.electronAPI.transcribeLocalWhisper(audio, {
            model: "tiny",
            language: "en",
          });
          if (!reply.success || !reply.text?.trim()) throw new Error("No local transcript");
          reference ??= reply.text;
          results.push({
            ms: Math.round(performance.now() - from),
            chars: reply.text.length,
            matchesFirst: reply.text === reference,
          });
        }
        return results;
      }, fs.readFileSync(process.argv[6]).toString("base64"));
      return;
    }
    if (languageTest) {
      stats.samples = [];
      for (const [voice, reference] of [
        ["Samantha", "Please send the updated budget to Maya on Friday morning."],
        ["Damayanti", "Tolong kirim laporan ke Maya hari Jumat pukul tiga sore."],
        ["Damayanti", "Tolong kirim revised budget ke Maya sebelum meeting hari Jumat."],
      ]) {
        const aiff = path.join(scratch, "speech.aiff");
        const sample = path.join(scratch, "speech.wav");
        execFileSync("say", ["-v", voice, "-o", aiff, reference]);
        execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", aiff, sample]);
        const result = await panel.evaluate(async (bytes) => {
          const start = performance.now();
          const reply = await window.electronAPI.transcribeLocalWhisper(
            Uint8Array.fromBase64(bytes).buffer,
            { model: "turbo-q5" }
          );
          return {
            text: reply.text,
            success: reply.success,
            ms: Math.round(performance.now() - start),
          };
        }, fs.readFileSync(sample).toString("base64"));
        stats.samples.push({ voice, reference, ...result });
        fs.unlinkSync(sample);
        fs.unlinkSync(aiff);
      }
      return;
    }
    if (pilot) {
      await pilot.verify(panel, shot);
      if (tiny) await pilot.overlay(panel, out, fs.readFileSync(tiny).toString("base64"));
      stats.recovery = true;
      return;
    }
    await delay(4000);
    stats.idle = [];
    for (let i = 0; i < 5; i++) {
      await delay(1000);
      stats.idle.push(sample(child.pid));
    }
    await shot("Home");
    const nav = panel.locator("nav[aria-label=Primary]");
    stats.overflow = [];
    const cdp = await context.newCDPSession(panel);
    for (const width of wav ? [960, 680] : [960, 680, 480]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: width === 480 ? 480 : 640,
        deviceScaleFactor: width === 680 ? 2 : 1,
        mobile: false,
      });
      for (const label of ["Dictation", "History", "Notes", "Vocabulary", "Settings", "About"]) {
        await nav.getByText(label, { exact: true }).click();
        await delay(200);
        await shot(label + width);
        const extra = await panel
          .locator(".uc-canvas")
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        if (extra) stats.overflow.push([label, width, extra]);
      }
    }
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await nav.getByText("Dictation", { exact: true }).click();
    await panel.keyboard.press("Tab");
    stats.keyboard = await panel.evaluate(() => document.activeElement.innerText);
    if (wav && tiny) {
      // Use the browser capture and real IPC decoder independently of OS permission state.
      await panel.evaluate(async (fixture) => {
        const graph = new AudioContext();
        const source = graph.createBufferSource();
        source.buffer = await graph.decodeAudioData(Uint8Array.fromBase64(fixture).buffer);
        const sink = graph.createMediaStreamDestination();
        source.connect(sink);
        const stream = sink.stream;
        await graph.resume();
        source.start();
        const recorder = new MediaRecorder(stream);
        window.testRecording = new Promise((resolve) => {
          recorder.ondataavailable = async (e) => resolve(await e.data.arrayBuffer());
        });
        window.endTest = () => {
          recorder.stop();
          void graph.close();
          stream.getTracks().forEach((t) => t.stop());
        };
        recorder.start();
      }, fs.readFileSync(wav).toString("base64"));
      stats.recording = [];
      for (let i = 0; i < 5; i++) {
        await delay(1000);
        stats.recording.push(sample(child.pid));
      }
      stats.asr = await panel.evaluate(async () => {
        window.endTest();
        const audio = await window.testRecording;
        const start = performance.now();
        const result = await window.electronAPI.transcribeLocalWhisper(audio, {
          model: "tiny",
          language: "en",
        });
        return {
          ms: Math.round(performance.now() - start),
          bytes: audio.byteLength,
          success: result.success,
          chars: result.text?.length,
          error: result.error,
        };
      });
    }
  } finally {
    if (child.exitCode === null) child.kill();
    await exited;
    console.log(JSON.stringify(stats));
  }
}
bench()
  .then(() => trayTest && bench(true))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    pilot?.close();
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4 });
  });
