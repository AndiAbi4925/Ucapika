import Carbon
import Cocoa
import Foundation
import Darwin

let TIMEOUT_SECONDS: Double = 30.0
let MAX_OUTPUT_BYTES = 10240
let MAX_BASE64_SOURCE_CHARS = 7000

var monitoredElement: AXUIElement?
var observer: AXObserver?
var monitoredPid: pid_t = 0

func writeOutput(_ message: String) {
    FileHandle.standardOutput.write((message + "\n").data(using: .utf8)!)
    fflush(stdout)
}

func writeError(_ message: String) {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
}

func writeTextOutput(_ prefix: String, _ value: String) {
    let truncated = String(value.prefix(MAX_OUTPUT_BYTES))
    if truncated.contains("\n") || truncated.contains("\r") {
        let capped = String(truncated.prefix(MAX_BASE64_SOURCE_CHARS))
        let encoded = Data(capped.utf8).base64EncodedString()
        writeOutput("\(prefix)_B64:\(encoded)")
        return
    }

    writeOutput("\(prefix):\(truncated)")
}

func elementRole(_ element: AXUIElement) -> String? {
    var roleValue: AnyObject?
    guard AXUIElementCopyAttributeValue(
        element,
        kAXRoleAttribute as CFString,
        &roleValue
    ) == .success else { return nil }
    return roleValue as? String
}

func isEditableTextElement(_ element: AXUIElement) -> Bool {
    // A live selection means an editable verdict would let generated text
    // paste over the user's highlighted text (--editable-target mode probes
    // an element whose selection state the caller could not read itself).
    var selectedTextValue: AnyObject?
    if AXUIElementCopyAttributeValue(
        element,
        kAXSelectedTextAttribute as CFString,
        &selectedTextValue
    ) == .success, let selectedText = selectedTextValue as? String, !selectedText.isEmpty {
        return false
    }

    var enabledValue: AnyObject?
    if AXUIElementCopyAttributeValue(
        element,
        kAXEnabledAttribute as CFString,
        &enabledValue
    ) == .success, let enabled = enabledValue as? Bool, !enabled {
        return false
    }

    var subroleValue: AnyObject?
    if AXUIElementCopyAttributeValue(
        element,
        kAXSubroleAttribute as CFString,
        &subroleValue
    ) == .success, subroleValue as? String == "AXSecureTextField" {
        return false
    }

    guard let role = elementRole(element),
          ["AXTextField", "AXTextArea", "AXComboBox"].contains(role)
    else {
        return false
    }

    var settable = DarwinBoolean(false)
    if AXUIElementIsAttributeSettable(
        element,
        kAXValueAttribute as CFString,
        &settable
    ) == .success, settable.boolValue {
        return true
    }

    settable = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(
        element,
        kAXSelectedTextAttribute as CFString,
        &settable
    ) == .success && settable.boolValue
}

func accessibilityValue(_ element: AXUIElement, _ attribute: String) -> AnyObject? {
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success else {
        return nil
    }
    return value
}

func accessibilityElement(_ element: AXUIElement, _ attribute: String) -> AXUIElement? {
    guard let value = accessibilityValue(element, attribute),
          CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

func collapsedCaret(_ element: AXUIElement) -> CFIndex? {
    guard let value = accessibilityValue(element, kAXSelectedTextRangeAttribute),
          CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
    let rangeValue = value as! AXValue
    var range = CFRange()
    guard AXValueGetValue(rangeValue, .cfRange, &range),
          range.location >= 0, range.length == 0 else { return nil }
    return range.location
}

// A keyboard fallback can insert simple prose without ever touching the pasteboard.
// Reject control characters and single-character events that an app can interpret as commands.
func dictationKeyChunks(_ text: String) -> [String]? {
    guard text.count > 1, text.utf16.count <= 2000,
          !text.contains(where: \.isNewline),
          !text.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }),
          let input = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue(),
          let type = TISGetInputSourceProperty(input, kTISPropertyInputSourceType),
          Unmanaged<CFString>.fromOpaque(type).takeUnretainedValue() == kTISTypeKeyboardLayout else {
        return nil
    }
    var chunks: [String] = []
    var chunk = ""
    for character in text {
        if chunk.utf16.count + character.utf16.count > 20 {
            chunks.append(chunk)
            chunk = ""
        }
        chunk.append(character)
    }
    if chunk.count == 1, var previous = chunks.popLast(), previous.count > 1 {
        chunk.insert(previous.removeLast(), at: chunk.startIndex)
        chunks.append(previous)
    }
    chunks.append(chunk)
    return chunks.allSatisfy { $0.count > 1 && $0.utf16.count <= 20 } ? chunks : nil
}

// Hold the native references in one process so AX equality compares the
// actual window and field. The helper reports verdicts, never field contents.
func watchDictationTarget(ownerPid: pid_t) {
    let terminalBundles: Set<String> = [
        "com.apple.terminal", "com.googlecode.iterm2", "dev.warp.warp-stable",
        "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "com.github.wez.wezterm",
        "org.alacritty", "co.zeit.hyper", "com.panic.prompt3",
    ]
    guard AXIsProcessTrusted() else {
        writeOutput("ACCESSIBILITY_REQUIRED")
        return
    }
    guard !IsSecureEventInputEnabled(),
          let application = NSWorkspace.shared.frontmostApplication,
          application.processIdentifier != ownerPid,
          let bundle = application.bundleIdentifier?.lowercased(),
          !terminalBundles.contains(bundle) else {
        writeOutput("UNAVAILABLE")
        return
    }
    let pid = application.processIdentifier
    let app = AXUIElementCreateApplication(pid)
    // Chromium advertises a writable AXSelectedText even when the setter is a no-op.
    let chromiumIdentifiers = [
        "com.google.chrome", "org.chromium.chromium", "com.brave.browser", "com.microsoft.edgemac",
        "company.thebrowser.browser", "company.thebrowser.dia", "com.vivaldi.vivaldi",
        "com.operasoftware.opera", "ai.perplexity.comet",
    ]
    let chromium = chromiumIdentifiers.contains { bundle == $0 || bundle.hasPrefix($0 + ".") }
    AXUIElementSetMessagingTimeout(app, 0.25)
    guard let window = accessibilityElement(app, kAXFocusedWindowAttribute),
          let field = accessibilityElement(app, kAXFocusedUIElementAttribute),
          let caret = collapsedCaret(field), isEditableTextElement(field) else {
        writeOutput("UNAVAILABLE")
        return
    }
    let originalText = accessibilityValue(field, kAXValueAttribute) as? String
    writeOutput("READY \(pid)")

    func sameField() -> Bool {
        guard !IsSecureEventInputEnabled(),
              NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
              let currentWindow = accessibilityElement(app, kAXFocusedWindowAttribute),
              let currentField = accessibilityElement(app, kAXFocusedUIElementAttribute),
              CFEqual(window, currentWindow), CFEqual(field, currentField),
              NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
              !IsSecureEventInputEnabled() else {
            return false
        }
        return true
    }

    func confirms(_ expected: String, by deadline: TimeInterval) -> Bool {
        repeat {
            guard sameField() else { return false }
            if accessibilityValue(field, kAXValueAttribute) as? String == expected { return true }
            usleep(15_000)
        } while ProcessInfo.processInfo.systemUptime < deadline
        return false
    }

    func insert(_ transcript: String) -> String {
        guard let original = originalText, caret <= original.utf16.count else { return "UNSUPPORTED" }
        guard accessibilityValue(field, kAXValueAttribute) as? String == original else { return "UNAVAILABLE" }
        let originalValue = original as NSString
        let range = NSRange(location: caret, length: 0)
        let deadline = ProcessInfo.processInfo.systemUptime + 1.1
        var writable = DarwinBoolean(false)
        if !chromium, AXUIElementIsAttributeSettable(field, kAXSelectedTextAttribute as CFString, &writable) == .success,
           writable.boolValue {
            guard sameField(), isEditableTextElement(field), collapsedCaret(field) == caret,
                  accessibilityValue(field, kAXValueAttribute) as? String == original else { return "UNAVAILABLE" }
            guard AXUIElementSetAttributeValue(field, kAXSelectedTextAttribute as CFString, transcript as CFString) == .success else {
                return "UNCONFIRMED"
            }
            return confirms(originalValue.replacingCharacters(in: range, with: transcript), by: deadline)
                ? "INSERTED" : "UNCONFIRMED"
        }
        guard let chunks = dictationKeyChunks(transcript) else { return "UNSUPPORTED" }
        var inserted = ""
        for chunk in chunks {
            guard ProcessInfo.processInfo.systemUptime < deadline,
                  sameField(), isEditableTextElement(field),
                  collapsedCaret(field) == caret + inserted.utf16.count,
                  accessibilityValue(field, kAXValueAttribute) as? String ==
                    originalValue.replacingCharacters(in: range, with: inserted) else {
                return inserted.isEmpty ? "UNAVAILABLE" : "UNCONFIRMED"
            }
            let units = Array(chunk.utf16)
            guard let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true),
                  let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false) else { return "UNCONFIRMED" }
            for event in [down, up] {
                event.flags = []
                event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
                event.postToPid(pid)
            }
            inserted += chunk
            guard confirms(originalValue.replacingCharacters(in: range, with: inserted), by: deadline) else {
                return "UNCONFIRMED"
            }
        }
        return "INSERTED"
    }

    while let command = readLine() {
        guard AXIsProcessTrusted() else { writeOutput("ACCESSIBILITY_REQUIRED"); return }
        guard sameField(), isEditableTextElement(field), collapsedCaret(field) == caret else {
            writeOutput("UNAVAILABLE")
            return
        }
        if command == "check" {
            writeOutput("VALID")
            continue
        }
        if command.hasPrefix("insert "), let data = Data(base64Encoded: String(command.dropFirst(7))),
           let transcript = String(data: data, encoding: .utf8), !transcript.isEmpty {
            writeOutput(insert(transcript))
        }
        return
    }
}

func readCurrentValue() -> String? {
    guard let element = monitoredElement else { return nil }
    var value: AnyObject?
    let result = AXUIElementCopyAttributeValue(element, kAXValueAttribute as CFString, &value)
    guard result == .success, let str = value as? String else { return nil }
    return str
}

func observerCallback(
    _ observer: AXObserver,
    _ element: AXUIElement,
    _ notification: CFString,
    _ refcon: UnsafeMutableRawPointer?
) {
    if let value = readCurrentValue() {
        writeTextOutput("CHANGED", value)
    }
}

if CommandLine.arguments.count == 3, CommandLine.arguments[1] == "--watch-dictation-target",
   let ownerPid = Int32(CommandLine.arguments[2]), ownerPid > 0 {
    watchDictationTarget(ownerPid: ownerPid)
    exit(0)
}

// Usage: macos-text-monitor <pid>
//        macos-text-monitor --selected-text <pid>
//        macos-text-monitor --editable-target <pid>
//        macos-text-monitor --window-bounds <pid>
//        macos-text-monitor --app-context <pid>
let selectionReadMode = CommandLine.arguments.count >= 3 &&
    CommandLine.arguments[1] == "--selected-text"
let editableTargetMode = CommandLine.arguments.count >= 3 &&
    CommandLine.arguments[1] == "--editable-target"
let windowBoundsMode = CommandLine.arguments.count >= 3 &&
    CommandLine.arguments[1] == "--window-bounds"
let appContextMode = CommandLine.arguments.count >= 3 &&
    CommandLine.arguments[1] == "--app-context"
let pidArgumentIndex =
    selectionReadMode || editableTargetMode || windowBoundsMode || appContextMode ? 2 : 1

guard CommandLine.arguments.count > pidArgumentIndex,
      let targetPid = Int32(CommandLine.arguments[pidArgumentIndex]),
      targetPid > 0 else {
    writeError(
        "Usage: macos-text-monitor [--selected-text|--editable-target|--window-bounds|--app-context] <pid>"
    )
    writeOutput("NO_ELEMENT")
    exit(1)
}

monitoredPid = targetPid

// Reports the target's window rect so the caller can tell which display the user
// is working on. Asks the window server rather than accessibility on purpose:
// AXFocusedWindow is unavailable in exactly the apps whose accessibility tree
// stays dormant (Chromium), and window bounds need no Screen Recording
// permission — only window *titles* do.
if windowBoundsMode {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    let windows = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] ?? []
    // Largest window rather than frontmost: layer 0 still includes the full-width
    // toolbar strips Arc-family browsers float above their content, and one of
    // those spanning another display would name the wrong screen.
    var best: (x: Int, y: Int, width: Int, height: Int, area: Double)?
    for window in windows {
        guard let ownerPid = window[kCGWindowOwnerPID as String] as? pid_t, ownerPid == targetPid,
              let layer = window[kCGWindowLayer as String] as? Int, layer == 0,
              let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let x = bounds["X"] as? Double, let y = bounds["Y"] as? Double,
              let width = bounds["Width"] as? Double, let height = bounds["Height"] as? Double
        else { continue }
        let area = width * height
        if area > (best?.area ?? 0) {
            best = (Int(x), Int(y), Int(width), Int(height), area)
        }
    }

    guard let window = best else {
        writeOutput("NO_WINDOW")
        exit(1)
    }
    writeOutput("BOUNDS:\(window.x),\(window.y),\(window.width),\(window.height)")
    exit(0)
}

// Names the target app and the page a browser shows, so dictation cleanup can
// match the tone to where the text goes. The window title comes from
// accessibility, which needs no Screen Recording permission (only window
// server titles do); the page URL comes from the focused element's web area,
// which Safari exposes and Chromium exposes once its tree is awake. Only the
// URL's host is printed. Anything unreadable is left out.
if appContextMode {
    if let app = NSRunningApplication(processIdentifier: targetPid) {
        if let name = app.localizedName { writeTextOutput("APP_NAME", name) }
        if let bundleId = app.bundleIdentifier { writeTextOutput("BUNDLE_ID", bundleId) }
    }

    // Set on the system-wide element, the timeout covers every element read
    // below, so a busy app can't hold the dictation for the 6 s default.
    AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 0.5)
    let app = AXUIElementCreateApplication(targetPid)
    func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
        var value: AnyObject?
        return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success
            ? value : nil
    }

    if let window = attribute(app, kAXFocusedWindowAttribute),
       let title = attribute(window as! AXUIElement, kAXTitleAttribute) as? String,
       !title.isEmpty {
        writeTextOutput("WINDOW_TITLE", title)
    }

    var element = attribute(app, kAXFocusedUIElementAttribute).map { $0 as! AXUIElement }
    for _ in 0..<40 {
        guard let current = element else { break }
        if elementRole(current) == "AXWebArea" {
            if let host = (attribute(current, "AXURL") as? URL)?.host {
                writeOutput("URL_HOST:\(host)")
            }
            break
        }
        element = attribute(current, kAXParentAttribute).map { $0 as! AXUIElement }
    }
    exit(0)
}

// Read original text from stdin (monitoring mode only). Selection reads are
// spawned via execFile, which keeps stdin open without writing — blocking on
// readLine there would hang until the caller's timeout kills the process.
var originalText = ""
if !selectionReadMode && !editableTargetMode, let line = readLine(strippingNewline: true) {
    originalText = line
}

// Target the specific application by PID (passed from the Electron host
// which captures it BEFORE the overlay steals focus).
let appElement = AXUIElementCreateApplication(monitoredPid)
let maxRetries = 5
var focusedElement: AXUIElement? = nil

for attempt in 1...maxRetries {
    var elementValue: AnyObject?
    let elementResult = AXUIElementCopyAttributeValue(
        appElement,
        kAXFocusedUIElementAttribute as CFString,
        &elementValue
    )

    if elementResult == .success, let element = elementValue {
        focusedElement = (element as! AXUIElement)
        if attempt > 1 {
            writeError("Got focused element on attempt \(attempt)")
        }
        break
    } else {
        writeError("Attempt \(attempt)/\(maxRetries): Cannot get focused element for PID \(monitoredPid) (error: \(elementResult.rawValue))")
    }

    if attempt < maxRetries {
        Thread.sleep(forTimeInterval: 0.3)
    }
}

// The editable probe answers in three states: UNKNOWN is the dormant-tree
// signature (Chromium-family apps never resolve a focused element, or resolve
// only the bare window), telling the caller accessibility cannot see the field
// — distinct from a resolved non-text element, a confirmed NOT_EDITABLE.
if editableTargetMode {
    // Secure input is a session-global flag set while a password field holds
    // keyboard focus, covering the fields a dormant tree hides from the
    // AXSecureTextField subrole check.
    if IsSecureEventInputEnabled() {
        writeOutput("NOT_EDITABLE")
        exit(0)
    }
    guard let element = focusedElement else {
        writeOutput("UNKNOWN")
        exit(0)
    }
    if isEditableTextElement(element) {
        writeOutput("EDITABLE")
    } else {
        writeOutput(elementRole(element) == "AXWindow" ? "UNKNOWN" : "NOT_EDITABLE")
    }
    exit(0)
}

guard let resolvedElement = focusedElement else {
    writeOutput("NO_ELEMENT")
    exit(1)
}

// Selection capture is a short-lived, read-only mode used before an AI edit.
// It deliberately uses the same AX client as the monitor so a packaged app's
// trusted native helper does not need to rely on System Events automation.
if selectionReadMode {
    var selectionValue: AnyObject?
    let selectionResult = AXUIElementCopyAttributeValue(
        resolvedElement,
        kAXSelectedTextAttribute as CFString,
        &selectionValue
    )

    if selectionResult == .success, let selection = selectionValue as? String {
        if selection.isEmpty {
            writeOutput(isEditableTextElement(resolvedElement) ? "EDITABLE_NONE:" : "NONE:")
        } else {
            writeTextOutput("SELECTED", selection)
        }
        exit(0)
    }

    if selectionResult == .noValue || selectionResult == .attributeUnsupported {
        // A dormant Chromium tree reports the window itself as the focused
        // element; its unsupported AXSelectedText is not evidence of an empty
        // selection, so surface it as UNKNOWN and let the synthetic-copy path
        // read the real selection state.
        writeOutput(elementRole(resolvedElement) == "AXWindow" ? "UNKNOWN:" : "NONE:")
        exit(0)
    }

    writeError("Cannot read selected text for PID \(monitoredPid) (error: \(selectionResult.rawValue))")
    writeOutput("UNAVAILABLE:")
    exit(1)
}

monitoredElement = resolvedElement
writeError("Monitoring element in PID \(monitoredPid)")

// Read initial value
guard let initialValue = readCurrentValue() else {
    writeError("Focused element has no text value")
    writeOutput("NO_VALUE")
    exit(0)
}

writeTextOutput("INITIAL_VALUE", initialValue)

// Create AXObserver for the target application's PID
var createdObserver: AXObserver?
let observerResult = AXObserverCreate(monitoredPid, observerCallback, &createdObserver)

guard observerResult == .success, let obs = createdObserver else {
    writeError("Failed to create AXObserver (error: \(observerResult.rawValue))")
    exit(1)
}

observer = obs

// Watch for value changes
let addResult = AXObserverAddNotification(
    obs,
    monitoredElement!,
    kAXValueChangedNotification as CFString,
    nil
)

if addResult != .success {
    writeError("Failed to add notification (error: \(addResult.rawValue))")
    exit(1)
}

// Add observer to run loop
CFRunLoopAddSource(
    CFRunLoopGetCurrent(),
    AXObserverGetRunLoopSource(obs),
    .commonModes
)

// Schedule auto-exit after timeout
DispatchQueue.main.asyncAfter(deadline: .now() + TIMEOUT_SECONDS) {
    CFRunLoopStop(CFRunLoopGetCurrent())
}

// Handle SIGTERM for clean exit
let signalSource = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
signal(SIGTERM, SIG_IGN)
signalSource.setEventHandler {
    CFRunLoopStop(CFRunLoopGetCurrent())
}
signalSource.resume()

CFRunLoopRun()
