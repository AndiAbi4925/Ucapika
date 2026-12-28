const { test } = require("node:test");
const assert = require("node:assert/strict");
const { act, createElement } = require("react");
const { createRoot } = require("react-dom/client");
const { createRendererServer, installHappyDom } = require("../lib/rendererTestHarness");

test("Notes offers manual snapshots, preserves local identity and requires a second click to delete", async (t) => {
  const window = await installHappyDom(t);
  const calls = [],
    restored = [];
  const local = { title: "Catatan", content: "Bahan rapat", id: 12, unrelated: "private" };
  const remote = { title: "Copy", content: "Separate text" };
  let items = [];
  window.electronAPI = {
    ucapikaBackup: async (action, data) => {
      calls.push({ action, data });
      switch (action) {
        case "status":
          return { available: true, connected: false };
        case "connect":
          return { connected: true };
        case "list":
          return { items };
        case "upload":
          items = [{ id: "copy", time: "2026-12-01T12:34:56Z", bytes: 40 }];
          return {};
        case "restore":
          return { note: remote };
        case "delete":
          items = [];
          return {};
        case "disconnect":
          return { connected: false };
        default:
          throw new Error("unexpected command");
      }
    },
  };
  const vite = await createRendererServer(t);
  const { UcapikaBackup } = await vite.ssrLoadModule("/components/ucapika/UcapikaBackup.tsx");
  const view = window.document.createElement("div");
  window.document.body.append(view);
  const root = createRoot(view);
  async function click(label) {
    const button = [...view.querySelectorAll("button")].find((node) => node.textContent === label);
    assert.ok(button && !button.disabled, label);
    await act(async () => button.click());
  }
  try {
    await act(async () =>
      root.render(
        createElement(UcapikaBackup, {
          note: local,
          disabled: false,
          restore: async (note) => restored.push(note),
        })
      )
    );
    view.querySelector("details").open = true;
    assert.match(view.textContent, /Automatic sync is off/);
    await click("Sign in with Google");
    assert.deepEqual(
      calls.map((call) => call.action),
      ["status", "connect", "list"]
    );
    await click("Back up this note");
    assert.deepEqual(calls.find((call) => call.action === "upload").data, {
      title: local.title,
      content: local.content,
    });
    await click("Restore copy");
    assert.deepEqual(restored, [remote]);
    assert.equal(local.id, 12);
    await click("Delete backup");
    await click("Cancel");
    assert.equal(
      calls.some((call) => call.action === "delete"),
      false
    );
    await click("Delete backup");
    await click("Permanently delete");
    assert.deepEqual(calls.find((call) => call.action === "delete").data, { id: "copy" });
    await click("Sign out");
    assert.match(view.textContent, /Signed out/);
    assert.doesNotMatch(view.textContent, /Back up this note/);
  } finally {
    await act(async () => root.unmount());
  }
});
