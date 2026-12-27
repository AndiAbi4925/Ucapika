const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const originalLoad = Module._load;
Module._load = function loadTrayWithStubs(request, parent, isMain) {
  if (request === "electron") return { Tray: class {}, Menu: {}, nativeImage: {}, app: {} };
  if (request === "./debugLogger") return { info: () => undefined, debug: () => undefined };
  if (request === "./dockManager") return {};
  if (request === "./i18nMain") return { i18nMain: { t: (key) => key } };
  return originalLoad.call(this, request, parent, isMain);
};
const TrayManager = require("../../src/helpers/tray");
Module._load = originalLoad;

function createTrayManager(calls, { dictating = false, visible = false } = {}) {
  const trayManager = new TrayManager();
  trayManager.windowManager = {
    isDictationPanelVisible: () => visible,
    isDictating: () => dictating,
    sendStartDictation: () => calls.push("start-dictation"),
    sendStopDictation: () => calls.push("stop-dictation"),
    openSettings: (section) => calls.push(section),
    showDictationPanel: (options) => calls.push(options),
    hideDictationPanel: () => calls.push("hide"),
  };
  return trayManager;
}

test("Ucapika exposes recording and settings without upstream meeting or agent actions", () => {
  const calls = [];
  const items = createTrayManager(calls).buildContextMenuTemplate();
  assert.deepEqual(
    items.map((item) => item.label || item.type),
    [
      "app.commandMenu.startListening",
      "Settings…",
      "separator",
      "tray.toggleDictation.show",
      "tray.openControlPanel",
      "separator",
      "tray.quit",
    ]
  );
  items[0].click();
  items[1].click();
  assert.deepEqual(calls, ["start-dictation", "general"]);
});

test("the tray's listen item stops the recording it reflects", () => {
  const calls = [];
  const [listen] = createTrayManager(calls, { dictating: true }).buildContextMenuTemplate();

  assert.equal(listen.label, "app.commandMenu.stopListening");
  listen.click();
  assert.deepEqual(calls, ["stop-dictation"]);
});

test("showing the recorder from the tray preserves focus and placement", () => {
  const calls = [];
  for (const visible of [true, false]) {
    const toggle = createTrayManager(calls, { visible }).buildContextMenuTemplate()[3];
    assert.equal(toggle.label, visible ? "tray.toggleDictation.hide" : "tray.toggleDictation.show");
    toggle.click();
  }
  assert.deepEqual(calls, ["hide", { focus: false }]);
});
