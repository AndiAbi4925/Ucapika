const test = require("node:test");
const assert = require("node:assert/strict");
const WhisperServerManager = require("../../src/helpers/whisperServer");

for (const action of ["stop", "exit", "replace"]) {
  test(`late health response after ${action} cannot mark a stale Whisper process ready`, async () => {
    const manager = new WhisperServerManager();
    manager.process = { killed: false };
    manager.checkHealth = async () => {
      if (action === "stop") manager._stopRequested = true;
      else if (action === "exit") manager.process = null;
      else manager.process = { killed: false };
      return true;
    };
    await assert.rejects(
      manager.waitForReady(() => ({ exitCode: 1 })),
      action === "exit" ? /died during startup/ : /interrupted by stop/
    );
    assert.equal(manager.ready, false);
  });
}

test("brief local startup polling backs off and waits for a healthy response", async (t) => {
  const manager = new WhisperServerManager();
  manager.process = { killed: false };
  let elapsed = 0;
  const delays = [];
  t.mock.method(Date, "now", () => elapsed);
  t.mock.method(global, "setTimeout", (fn, ms) => {
    delays.push(ms);
    elapsed += ms;
    fn();
  });
  manager.checkHealth = async () => elapsed >= 350;
  await manager.waitForReady(null, 500);
  assert.equal(manager.ready, true);
  assert.equal(delays[0], process.platform === "darwin" ? 20 : 100);
  assert.equal(delays.at(-1), 100);
  assert.ok(delays.length < 16);
});
