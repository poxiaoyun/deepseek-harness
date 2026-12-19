import AppKit
import ApplicationServices
import CryptoKit

// Exactly one request per process. Never print request bytes, field values or native errors.
struct Request: Decodable {
    let action: String
    let bundle: String?
    let snapshot: String?
    let element: Int?
    let text, keys, button: String?
    let display: UInt32?
    let x, y, width, height, dy: Int?
    let bounds: [Double]?
    let window: Window?
}

typealias JSON = [String: Any]
func failure(_ code: String) -> JSON { ["ok": false, "error": code] }

func geometry() -> Mapping? {
    let bounds = NSScreen.screens.compactMap { screen -> CGRect? in
        guard let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { return nil }
        return CGDisplayBounds(id.uint32Value)
    }.reduce(CGRect.null) { $0.union($1) }
    guard !bounds.isEmpty else { return nil }
    let display = DisplayGeometry(id: 0, x: bounds.minX, y: bounds.minY, widthPt: bounds.width, heightPt: bounds.height, scale: 1)
    return Mapping(shotW: Int(bounds.width), shotH: Int(bounds.height), display: display)
}

@MainActor func run(_ request: Request) async -> JSON {
    let action = request.action
    if action == "status" { return ["ok": true, "version": 1, "accessibility": AXPermission.trusted, "screenRecording": CGPreflightScreenCaptureAccess(), "displays": displays()] }
    if action == "screenshot" { return await screenshot(request.display) }
    if action == "apps" {
        let apps = NSWorkspace.shared.runningApplications.compactMap { app -> JSON? in
            guard app.activationPolicy == .regular, let id = app.bundleIdentifier, !protectedApp(id) else { return nil }
            return ["bundle": id, "name": app.localizedName ?? id]
        }
        return ["ok": true, "apps": Array(apps.prefix(100))]
    }
    guard ["observe", "press", "focus", "type", "key", "click", "scroll", "activate"].contains(action),
          let bundle = request.bundle, !bundle.isEmpty, !protectedApp(bundle) else { return failure("invalid_request") }
    if action == "activate" { return await openApplication(bundle) }
    guard AXPermission.trusted else { return failure("accessibility_required") }
    let matches = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).filter { $0.activationPolicy == .regular }
    guard matches.count == 1, let app = matches.first, let launched = app.launchDate else { return failure("app_unavailable") }
    if action == "click" || action == "scroll" { return pointer(request, app: app) }
    guard let mapping = geometry() else { return failure("display_unavailable") }
    let pid = app.processIdentifier
    let table = ElementReader.table(of: app, mapping: mapping, limit: 100)
    var controls: [JSON] = []
    var identity: [Any] = [bundle, pid, launched.timeIntervalSince1970]
    if let focused = AXNode.application(pid: pid).focused, !focused.isSecure, let snap = ElementReader.snapshot(focused) {
        identity.append([snap.role, snap.name, snap.frame] as [Any])
    }
    for (i, item) in table.entries.enumerated() {
        guard item.snapshot.pid == pid, !item.ref.isSecure else { continue }
        let info = item.info
        let label = [info.title, info.label, info.placeholder, info.help, info.ancestor, info.id,
                     info.role == "AXStaticText" ? info.value : nil].compactMap { $0 }.first ?? ""
        let control: JSON = ["element": i + 1, "role": info.role, "label": String(label.prefix(120)),
                             "enabled": item.snapshot.enabled, "actionable": item.actionable]
        controls.append(control)
        identity.append([control, item.snapshot.frame, item.snapshot.name, info.dialog ?? ""] as [Any])
    }
    guard let data = try? JSONSerialization.data(withJSONObject: identity, options: [.sortedKeys]) else { return failure("invalid_table") }
    let snapshot = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    if action == "observe" {
        return ["ok": true, "bundle": bundle, "snapshot": snapshot, "controls": controls, "truncated": table.truncated]
    }
    guard request.snapshot == snapshot else { return failure("stale_target") }
    if action == "key" { return shortcut(request.keys ?? "", app: app) }
    guard let n = request.element, n > 0, n <= table.entries.count,
          controls.contains(where: { $0["element"] as? Int == n }), !app.isTerminated else { return failure("stale_target") }
    let item = table.entries[n - 1]
    let node = item.ref
    guard item.actionable, !node.isSecure, node.enabled, node.pid == pid,
          ElementCheck.changed(item.snapshot, ElementReader.snapshot(node)) == nil else { return failure("stale_target") }
    // Only targeted AX operations. Never fall back to global input, clipboard, or a different app.
    let done: Bool
    switch action {
    case "press":
        done = node.isPressable && node.perform(kAXPressAction)
    case "focus":
        done = node.set(kAXFocusedAttribute, kCFBooleanTrue)
    case "type":
        guard node.isText, let text = request.text, !text.isEmpty, text.utf8.count <= 4096,
              node.isSettable(kAXSelectedTextAttribute), !node.isSecure else { return failure("input_unavailable") }
        done = node.set(kAXSelectedTextAttribute, text as CFString)
    default: return failure("invalid_request")
    }
    return done ? ["ok": true, "action": action, "element": n] : failure("action_refused")
}

let input = FileHandle.standardInput.readDataToEndOfFile()
let request = input.count <= 32768 ? try? JSONDecoder().decode(Request.self, from: input) : nil
let response: JSON
if let request { response = await run(request) } else { response = failure("invalid_request") }
if let data = try? JSONSerialization.data(withJSONObject: response) { FileHandle.standardOutput.write(data) }
