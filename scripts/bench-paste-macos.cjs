// Isolated AppKit insertion probe. No windows, general pasteboard, AX or key events.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
assert.equal(process.platform, "darwin");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ucapika-insert-"));
try {
  const root = process.argv[2] || path.join(__dirname, "..");
  const source = fs.readFileSync(path.join(root, "resources/macos-fast-paste.swift"), "utf8");
  const start = source.indexOf("let pasteSessionType");
  const end = source.indexOf("// End of TranscriptPromise.");
  assert.ok(start >= 0 && end > start);
  const harness = path.join(scratch, "main.swift");
  const binary = path.join(scratch, "measure");
  fs.writeFileSync(
    harness,
    `import Cocoa
${source.slice(start, end)}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let board = NSPasteboard.withUniqueName()
defer { board.releaseGlobally() }
let view = NSTextView(frame: NSMakeRect(0,0,640,300))
view.isRichText = false
let text = "Tolong kirim revised budget ke Maya sebelum meeting hari Jumat."
var elapsed = [Double]()
for i in 0..<36 {
    view.string = ""
    view.setSelectedRange(NSMakeRange(0,0))
    let started = ProcessInfo.processInfo.systemUptime
    let promise = TranscriptPromise(pasteboard: board, transcript: text, session: String(i))
    guard promise.write(), view.readSelection(from:board, type:.string) else {exit(2)}
    let duration = (ProcessInfo.processInfo.systemUptime - started) * 1000
    guard view.string == text else {exit(3)}
    if i >= 5 { elapsed.append(duration) }
}
print(String(data:try JSONEncoder().encode(elapsed),encoding:.utf8)!)
`
  );
  execFileSync("xcrun", ["swiftc", "-O", harness, "-o", binary]);
  const values = JSON.parse(execFileSync(binary, { encoding: "utf8" })).sort((a, b) => a - b);
  console.log(JSON.stringify({ runs: values.length, medianMs: values[15], p95Ms: values[29] }));
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
