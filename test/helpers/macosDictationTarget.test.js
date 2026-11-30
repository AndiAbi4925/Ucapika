const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { test } = require("node:test");
const { watchMacDictationTarget } = require("../../src/helpers/macosDictationTarget");

function openProbe() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {
      this.killed = true;
    },
  });
  const target = watchMacDictationTarget(
    { command: "text-monitor", args: [] },
    {
      ownerPid: 42,
      spawnProcess(command, args) {
        assert.equal(command, "text-monitor");
        assert.deepEqual(args, ["--watch-dictation-target", "42"]);
        return child;
      },
    }
  );
  return { target, child };
}

test("macOS dictation checks the same native session and declines a changed target", async () => {
  const { target, child } = openProbe();
  child.stdout.write("READY 765\n");
  assert.equal(await target.ready, 765);
  const commands = [];
  child.stdin.on("data", (data) => {
    commands.push(data.toString());
    child.stdout.write(commands.length === 1 ? "VALID\n" : "UNAVAILABLE\n");
  });
  assert.equal(await target.verify(), true);
  assert.equal(await target.verify(), false);
  assert.deepEqual(commands, ["check\n", "check\n"]);
  target.close();
  assert.equal(child.killed, true);
});

test("invalid native replies and cancellation never approve automatic insertion", async () => {
  const invalid = openProbe();
  invalid.child.stdout.write("INITIAL_VALUE:legacy helper\n");
  assert.equal(await invalid.target.ready, null);
  assert.equal(await invalid.target.verify(), false);
  assert.equal(invalid.child.killed, true);

  const cancelled = openProbe();
  cancelled.child.stdout.write("READY 765\n");
  assert.equal(await cancelled.target.ready, 765);
  const result = cancelled.target.verify();
  cancelled.target.close();
  assert.equal(await result, false);
});

test("native reports revoked Accessibility both before capture and during revalidation", async () => {
  const untrusted = openProbe();
  untrusted.child.stdout.write("ACCESSIBILITY_REQUIRED\n");
  assert.equal(await untrusted.target.ready, null);
  assert.equal(untrusted.target.failureReason, "accessibility-missing");

  const revoked = openProbe();
  revoked.child.stdout.write("READY 765\n");
  assert.equal(await revoked.target.ready, 765);
  revoked.child.stdin.on("data", () => revoked.child.stdout.write("ACCESSIBILITY_REQUIRED\n"));
  assert.equal(await revoked.target.verify(), false);
  assert.equal(revoked.target.failureReason, "accessibility-missing");
  revoked.target.close();
});

test("the original native session receives exact UTF-8 and confirms an insertion", async () => {
  const { target, child } = openProbe();
  const text = "Tolong kirim ke Maya.\nTerima kasih 🌿";
  child.stdout.write("READY 765\n");
  child.stdin.on("data", (chunk) => {
    const command = chunk.toString().trimEnd();
    assert.match(command, /^insert [A-Za-z0-9+/=]+$/);
    assert.equal(Buffer.from(command.slice(7), "base64").toString("utf8"), text);
    child.stdout.write("INSERTED\n");
  });
  assert.equal(await target.insert(text), "inserted");
  target.close();
});

for (const [reply, outcome] of [
  ["UNAVAILABLE", "target-changed"],
  ["UNSUPPORTED", "target-unavailable"],
  ["UNCONFIRMED", "paste-unconfirmed"],
  ["ACCESSIBILITY_REQUIRED", "accessibility-missing"],
  ["PASTE_READ 10", "paste-unconfirmed"],
]) {
  test(`insert maps ${reply} to safe recovery`, async () => {
    const { target, child } = openProbe();
    child.stdout.write("READY 765\n");
    child.stdin.on("data", () => child.stdout.write(`${reply}\n`));
    assert.equal(await target.insert("sample dictation"), outcome);
    target.close();
  });
}
