// macOS only. Opens a disposable AppKit receiver. Use a packaged macos-text-monitor.
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { setTimeout: delay } = require("node:timers/promises");
const { watchMacDictationTarget } = require("../src/helpers/macosDictationTarget");
assert.equal(process.platform, "darwin");
const helper = fs.realpathSync(process.argv[2]);
const scratch = fs.mkdtempSync(path.join("/private/tmp", "ucapika-ax-"));
async function run() {
  const contents = path.join(scratch, "Receiver.app", "Contents");
  const binary = path.join(contents, "MacOS", "Receiver");
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(
    path.join(contents, "Info.plist"),
    `<plist version="1.0"><dict>
    <key>CFBundleIdentifier</key><string>local.ucapika.qa.receiver</string>
    <key>CFBundleExecutable</key><string>Receiver</string>
    <key>CFBundlePackageType</key><string>APPL</string></dict></plist>`
  );
  execFileSync("xcrun", ["swiftc", path.join(__dirname, "qa-macos-target.swift"), "-o", binary]);
  execFileSync("codesign", ["--force", "--sign", "-", path.dirname(contents)]);
  const receiver = spawn(binary, [], { stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: receiver.stdout })[Symbol.asyncIterator]();
  async function ask(command) {
    receiver.stdin.write(command + "\n");
    return (await lines.next()).value;
  }
  const check = (text) => ask(Buffer.from(text).toString("base64"));
  try {
    await delay(600);
    execFileSync("open", ["-a", path.dirname(contents)]);
    await delay(600);
    const timings = [];
    for (let i = 0; i < 31; i++) {
      assert.equal(await ask("reset"), "ready", "receiver must be frontmost");
      const target = watchMacDictationTarget({ command: helper, args: [] });
      try {
        const pid = await target.ready;
        assert.equal(pid, receiver.pid, target.failureReason || "target must be the QA receiver");
        assert.ok(await target.verify());
        if (i === 30) {
          assert.equal(await ask("move"), "moved");
          assert.equal(await target.insert("do not insert"), "target-changed");
          assert.equal(await check("[]"), "matched");
          break;
        }
        const text = "Kirim laporan Friday, café 🗓️. ".repeat(i % 2 ? 25 : 1);
        const begin = performance.now();
        assert.equal(await target.insert(text), "inserted");
        timings.push(performance.now() - begin);
        assert.equal(await check("[" + text + "]"), "matched");
      } finally {
        target.close();
      }
    }
    console.log(JSON.stringify({ timings, changedCaretRefused: true }));
  } finally {
    receiver.stdin.end();
    receiver.kill();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(scratch, { recursive: true, force: true }));
