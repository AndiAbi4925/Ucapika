// Run against a copied macOS app executable or an installed Windows executable.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function checkDesktop() {
  // This function runs inside the packaged control panel.
  function check(value, description) {
    if (!value) throw new Error(description);
  }
  async function until(predicate, description) {
    const end = Date.now() + 12_000;
    while (Date.now() < end) {
      if (await predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(description);
  }
  function click(name, within = document) {
    const control = [...within.querySelectorAll("button")].find(
      (item) => item.getClientRects().length && item.innerText.trim() === name
    );
    check(control && !control.disabled, "Unavailable control: " + name);
    control.click();
  }
  await until(
    () => document.querySelector('nav[aria-label="Primary"]'),
    "Main window did not load"
  );
  const nav = document.querySelector('nav[aria-label="Primary"]');
  const api = window.electronAPI;
  check(api?.product === "ucapika", "Packaged preload did not identify Ucapika");
  check(
    [...nav.querySelectorAll("button")].map((item) => item.innerText).join("|") ===
      "Dictation|History|Notes|Vocabulary|Settings|About",
    "Unexpected desktop navigation"
  );
  check(localStorage.getItem("dataRetentionEnabled") === "false", "New profile retained history");
  check(localStorage.getItem("audioRetentionDays") === "0", "New profile retained audio");
  check((await api.getTranscriptions(-1)).length === 0, "Expected a fresh, empty database");

  const pilot = await api.ucapikaCloud("status");
  check(!pilot.error && !pilot.enabled && !pilot.available && pilot.pending.length === 0, "Unexpected cloud processing on a guest profile");
  click("Skip to Notes");
  await until(() => document.querySelector(".uc-notes-editor"), "Guest setup blocked local notes");
  click("Settings", nav);
  await until(() => document.querySelector("#uc-settings-models"), "Settings did not load");
  const advanced = document.querySelector(".uc-advanced");
  check(advanced && !advanced.open, "Key management should be under Advanced");
  advanced.open = true;
  const fallback = [...document.querySelectorAll('button[role="switch"]')].find((item) =>
    item.innerText.includes("Cloud fallback")
  );
  check(
    fallback?.disabled && fallback.getAttribute("aria-checked") === "false",
    "Cloud fallback enabled without a key"
  );
  click("About", nav);
  await until(() => document.body.innerText.includes("OpenWhispr Team"), "Upstream notice missing");

  click("Settings", nav);
  await until(
    () =>
      [...document.querySelectorAll("label")].some(
        (item) => item.textContent.trim() === "Save new dictations in local history"
      ),
    "History preference missing"
  );
  const historyToggle = [...document.querySelectorAll("label")]
    .find((item) => item.textContent.trim() === "Save new dictations in local history")
    .querySelector("input");
  historyToggle.click();
  const sample = "Ucapika installer smoke test.";
  const saved = await api.saveTranscription(sample, sample, { status: "completed" });
  check(saved?.success, "Could not save transcription to packaged SQLite");
  click("History", nav);
  await until(
    () => document.querySelector(".uc-history-entry")?.innerText.includes(sample),
    "Saved transcript missing from History"
  );
  click("Save as note", document.querySelector(".uc-history-entry"));
  await until(
    () => document.querySelector(".uc-notes-editor textarea")?.value === sample,
    "Transcript did not reach the Notes editor"
  );
  const notes = await api.getNotes("personal", -1, null, null, [await api.getPrivateSpaceId()]);
  check(
    notes.some((note) => note.content === sample),
    "Exported note missing from SQLite"
  );
  return "Six desktop sections, privacy defaults, keyless fallback state, SQLite history and Save as note passed.";
}

async function findPanel(profile, executable) {
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    if (executable.exitCode !== null || executable.signalCode) {
      throw new Error("Installed app exited before the desktop check");
    }
    try {
      const port = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(
        /\r?\n/
      )[0];
      if (/^\d+$/.test(port)) {
        const targets = await (
          await fetch("http://127.0.0.1:" + port + "/json/list", {
            signal: AbortSignal.timeout(2000),
          })
        ).json();
        const panel = targets.find((item) => {
          const url = new URL(item.url);
          return (
            item.type === "page" &&
            url.protocol === "file:" &&
            /\/app\.asar\/.*\/index\.html$/i.test(url.pathname) &&
            url.searchParams.get("panel") === "true"
          );
        });
        if (panel) return panel.webSocketDebuggerUrl;
      }
    } catch {
      // Electron may have written the port before its page list is ready.
    }
    await delay(150);
  }
  throw new Error("The installed Ucapika control panel was unavailable after 45 seconds");
}

async function checkPanel(url) {
  const socket = new WebSocket(url);
  try {
    await once(socket, "open", { signal: AbortSignal.timeout(8000) });
    const result = new Promise((resolve, reject) => {
      socket.addEventListener("message", ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== 1) return;
        const error =
          reply.error?.message ||
          reply.result?.exceptionDetails?.exception?.description ||
          reply.result?.exceptionDetails?.text;
        if (error) reject(new Error(error));
        else resolve(reply.result?.result?.value);
      });
      socket.addEventListener("close", () => reject(new Error("Desktop test connection closed")), {
        once: true,
      });
    });
    socket.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: {
          expression: "(" + checkDesktop.toString() + ")()",
          awaitPromise: true,
          returnByValue: true,
          userGesture: true,
          timeout: 40000,
        },
      })
    );
    const timeout = new AbortController();
    try {
      const message = await Promise.race([
        result,
        delay(45_000, null, { signal: timeout.signal }).then(() => {
          throw new Error("Desktop test timed out");
        }),
      ]);
      assert.equal(typeof message, "string");
      console.log(message);
    } finally {
      timeout.abort();
    }
  } finally {
    socket.close();
  }
}

const target = process.argv[2];
if (!target) throw new Error("Pass the installed Ucapika executable as the first argument");
const scratch = await mkdtemp(path.join(tmpdir(), "ucapika-install-"));
const profile = path.join(scratch, "profile");
const cache = path.join(scratch, "models");
try {
  if (process.platform === "win32" && /[^\x21-\x7E]/.test(cache)) {
    throw new Error(
      "Set TEMP to an ASCII path without spaces so the app uses the isolated QA model cache."
    );
  }
  // An existing directory tells the model-cache migration that this profile owns its cache.
  for (const name of ["whisper-models", "parakeet-models", "diarization-models", "models"]) {
    await mkdir(path.join(cache, name), { recursive: true });
  }
  await mkdir(profile);
  const child = spawn(
    path.resolve(target),
    [
      "--user-data-dir=" + profile,
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
    ],
    {
      cwd: scratch,
      stdio: "ignore",
      env: {
        ...process.env,
        OPENWHISPR_CHANNEL: "production",
        OPENWHISPR_CACHE_ROOT: cache,
        UCAPIKA_ENABLE_UPDATES: "0",
        UCAPIKA_PRIVATE_PILOT: "0",
        UCAPIKA_GUEST_TOKEN: "",
        OPENAI_API_KEY: "",
        OPENWHISPR_API_KEY: "",
      },
    }
  );
  await once(child, "spawn");
  const exited = once(child, "exit");
  try {
    await checkPanel(await findPanel(profile, child));
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exited;
  }
} finally {
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
