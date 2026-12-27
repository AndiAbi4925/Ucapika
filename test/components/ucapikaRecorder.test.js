const test = require("node:test");
const assert = require("node:assert/strict");
const { act, createElement } = require("react");
const { createRoot } = require("react-dom/client");
const { createRendererServer, installHappyDom } = require("../lib/rendererTestHarness");

test("the recorder stops its clock after recording and announces only real summary progress", async (t) => {
  const window = await installHappyDom(t);
  let onSummary;
  window.electronAPI = {
    product: "ucapika",
    onUcapikaSummary(fn) {
      onSummary = fn;
      return () => {
        onSummary = null;
      };
    },
  };
  const vite = await createRendererServer(t);
  const { RecorderStatus } = await vite.ssrLoadModule("/components/dictation/RecorderStatus.tsx");
  const { VoicePill } = await vite.ssrLoadModule("/components/dictation/VoicePill.tsx");
  const view = window.document.createElement("div");
  window.document.body.append(view);
  const root = createRoot(view);
  const render = (props) => act(async () => root.render(createElement(RecorderStatus, props)));
  try {
    await act(async () =>
      root.render(
        createElement(VoicePill, {
          variant: "floating",
          state: "idle",
          getAudioLevel: () => assert.fail("idle sampling"),
        })
      )
    );
    assert.ok(view.querySelector(".uc-recorder-logo"));
    assert.equal(view.querySelector(".voice-pill-waveform canvas"), null);
    let timer;
    t.mock.method(window, "setInterval", (fn, ms) => {
      assert.equal(ms, 1000);
      timer = fn;
      return 42;
    });
    t.mock.method(window, "clearInterval", (id) => {
      assert.equal(id, 42);
      timer = null;
    });
    await render({ preparing: true });
    assert.match(view.textContent, /Opening microphone/);
    assert.equal(timer, undefined);
    await render({ recording: true });
    assert.equal(view.querySelector('[role="timer"]').textContent, "0:00");
    assert.ok(timer);
    await render({ processing: true });
    assert.equal(timer, null);
    assert.match(view.textContent, /Transcribing/);
    await act(async () => onSummary());
    assert.match(view.textContent, /Creating your summary/);
    await render({});
    assert.equal(view.textContent, "");
    assert.equal(onSummary, null);
    await render({ processing: true });
    assert.match(view.textContent, /Transcribing/);
  } finally {
    await act(async () => root.unmount());
  }
});
