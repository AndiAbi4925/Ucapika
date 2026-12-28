// Disposable receiver for qa-macos-target.cjs. Never open a user's documents.
import Cocoa

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let frame = NSRect(x: 0, y: 0, width: 520, height: 160)
let window = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
let view = NSTextView(frame: frame)
view.isRichText = false
view.isAutomaticTextReplacementEnabled = false
window.contentView = view
window.title = "Ucapika insertion test"
window.center()
app.finishLaunching()
window.makeKeyAndOrderFront(nil)
window.makeFirstResponder(view)
app.activate(ignoringOtherApps: true)

func report(_ message: String) {
    print(message)
    fflush(stdout)
}

func focused() -> Bool {
    NSWorkspace.shared.frontmostApplication?.processIdentifier == getpid()
        && window.isKeyWindow && window.firstResponder === view
}

DispatchQueue.main.asyncAfter(deadline: .now() + 45) { exit(2) }
DispatchQueue.global().async {
    while let command = readLine() {
        DispatchQueue.main.sync {
            guard focused() else {
                report("inactive")
                return
            }
            switch command {
            case "reset":
                view.string = "[]"
                view.setSelectedRange(NSRange(location: 1, length: 0))
                report("ready")
            case "move":
                view.setSelectedRange(NSRange(location: 0, length: 0))
                report("moved")
            default:
                // Compare in the receiver. No field text leaves this process.
                let expected = Data(base64Encoded: command).flatMap { String(data: $0, encoding: .utf8) }
                report(expected == view.string ? "matched" : "mismatch")
            }
        }
    }
    exit(0)
}
app.run()
