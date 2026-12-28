const test = require("node:test");
const assert = require("node:assert/strict");
const { act, createElement } = require("react");
const { createRoot } = require("react-dom/client");
const {
  createRendererServer,
  installHappyDom,
  installMicCaptureGlobals,
} = require("../lib/rendererTestHarness");

test("practice rejects a header-only take and transcribes the next short take", async (t) => {
  const window = await installHappyDom(t);
  installMicCaptureGlobals(t);
  const calls = [];
  const reservations = [];
  const warmed = [];
  window.electronAPI = {
    warmWhisperForCapture: async (model) => {
      warmed.push(model);
      throw new Error("Cold start unavailable");
    },
    setUcapikaPracticeActive: async (id, active) => {
      reservations.push({ id, active });
      return true;
    },
    onUcapikaPracticeDismissed: () => () => {},
    transcribeLocalWhisper: async (audio) => {
      calls.push(audio.byteLength);
      return { success: true, text: "Yes." };
    },
  };
  let size = 110;
  const originalRecorder = globalThis.MediaRecorder;
  globalThis.MediaRecorder = class {
    mimeType = "audio/webm";
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable({ data: new Blob([new Uint8Array(size)]) });
      this.onstop();
    }
  };
  t.after(() => {
    if (originalRecorder === undefined) delete globalThis.MediaRecorder;
    else globalThis.MediaRecorder = originalRecorder;
  });

  const vite = await createRendererServer(t);
  const { UcapikaPractice } = await vite.ssrLoadModule("/components/ucapika/UcapikaPractice.tsx");
  const container = window.document.createElement("div");
  window.document.body.append(container);
  const root = createRoot(container);
  async function press(label) {
    const button = [...container.querySelectorAll("button")].find(
      (item) => item.textContent === label
    );
    assert.ok(button, `Missing ${label}`);
    await act(async () => button.click());
  }
  try {
    await act(async () =>
      root.render(
        createElement(UcapikaPractice, {
          micAllowed: true,
          speechReady: true,
          deviceId: "",
          model: "turbo-q5",
          onClose() {},
        })
      )
    );
    await press("Start practice recording");
    await press("Finish recording");
    assert.deepEqual(calls, []);
    assert.match(container.querySelector('[role="alert"]').textContent, /No audio was captured/);

    size = 3000;
    await press("Start practice recording");
    await press("Finish recording");
    assert.deepEqual(calls, [3000]);
    assert.deepEqual(warmed, ["turbo-q5", "turbo-q5"]);
    assert.equal(container.querySelector("textarea").value, "Yes.");
    let copied;
    window.electronAPI.writeClipboard = async (text) => {
      copied = text;
      return { success: true };
    };
    await press("Copy");
    assert.equal(copied, "Yes.");
    assert.deepEqual(
      reservations.map((entry) => entry.active),
      [true, false, true, false]
    );
    assert.equal(reservations[0].id, reservations[1].id);
    assert.equal(reservations[2].id, reservations[3].id);
  } finally {
    await act(async () => root.unmount());
  }
});
