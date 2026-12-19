import AppKit
import ApplicationServices
import ScreenCaptureKit

func protectedApp(_ id: String) -> Bool {
    let lower = id.lowercased()
    return lower.hasPrefix("cn.xiaoshiai.rune.harness") ||
        ["com.apple.securityagent", "com.apple.authorizationhost", "com.apple.loginwindow",
         "com.apple.systempreferences", "com.apple.passwords", "com.apple.keychainaccess"].contains(lower)
}

func displays() -> [CGDirectDisplayID] {
    NSScreen.screens.compactMap { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value }
}

func openApplication(_ bundle: String) async -> JSON {
    guard !protectedApp(bundle), let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle),
          Bundle(url: url)?.bundleIdentifier == bundle else { return failure("app_unavailable") }
    let config = NSWorkspace.OpenConfiguration()
    config.activates = true
    do {
        let app = try await NSWorkspace.shared.openApplication(at: url, configuration: config)
        return app.bundleIdentifier == bundle ? ["ok": true, "bundle": bundle] : failure("app_unavailable")
    } catch { return failure("app_unavailable") }
}

struct Window: Codable, Equatable {
    let pid: Int32
    let id: UInt32
    let bundle: String
    let x, y, width, height: Double
    var bounds: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

func windows() -> [Window] {
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [JSON] ?? []
    return list.compactMap { row in
        guard let pid = row[kCGWindowOwnerPID as String] as? Int32,
              let app = NSRunningApplication(processIdentifier: pid), let bundle = app.bundleIdentifier,
              !protectedApp(bundle), (row[kCGWindowLayer as String] as? Int) == 0,
              let id = row[kCGWindowNumber as String] as? UInt32,
              let rect = row[kCGWindowBounds as String] as? [String: Double],
              let x = rect["X"], let y = rect["Y"], let w = rect["Width"], let h = rect["Height"] else { return nil }
        return Window(pid: pid, id: id, bundle: bundle, x: x, y: y, width: w, height: h)
    }
}

func screenshot(_ selected: UInt32?) async -> JSON {
    guard CGPreflightScreenCaptureAccess() else { return failure("screen_permission_required") }
    let id = selected ?? CGMainDisplayID()
    do {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first(where: { $0.displayID == id }) else { return failure("display_unavailable") }
        let hidden = content.applications.filter { protectedApp($0.bundleIdentifier) }
        let filter = SCContentFilter(display: display, excludingApplications: hidden, exceptingWindows: [])
        let config = SCStreamConfiguration()
        let bounds = CGDisplayBounds(id)
        let size = Mapping.frameSize(widthPt: bounds.width, heightPt: bounds.height, scale: 1, maxEdge: 1440)
        config.width = size.0
        config.height = size.1
        config.showsCursor = false
        let before = windows()
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        guard before == windows(), bounds == CGDisplayBounds(id) else { return failure("stale_target") }
        let rep = NSBitmapImageRep(cgImage: image)
        guard let bytes = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) else { return failure("capture_failed") }
        let visible = before.filter { $0.bounds.intersects(bounds) }
        let list = try JSONSerialization.jsonObject(with: JSONEncoder().encode(visible))
        return ["ok": true, "display": id, "data": bytes.base64EncodedString(), "windows": list,
                "bounds": [bounds.minX, bounds.minY, bounds.width, bounds.height], "width": image.width, "height": image.height]
    } catch { return failure("capture_failed") }
}

func pointer(_ request: Request, app: NSRunningApplication) -> JSON {
    guard let window = request.window, let id = request.display, displays().contains(id),
          let x = request.x, let y = request.y, let width = request.width, let height = request.height,
          x >= 0, y >= 0, x < width, y < height, let bounds = request.bounds,
          window.pid == app.processIdentifier, window.bundle == request.bundle,
          let dy = request.dy, (-30...30).contains(dy) else { return failure("invalid_request") }
    let b = CGDisplayBounds(id)
    guard bounds == [b.minX, b.minY, b.width, b.height] else { return failure("stale_target") }
    let display = DisplayGeometry(id: id, x: b.minX, y: b.minY, widthPt: b.width, heightPt: b.height, scale: 1)
    let point = Mapping(shotW: width, shotH: height, display: display).toGlobal(Double(x), Double(y))
    let p = CGPoint(x: point.x, y: point.y)
    guard windows().first(where: { $0.bounds.contains(p) }) == window,
          CGEventPoster.windowID(pid: window.pid, at: p) == window.id,
          let hit = AXNode.application(pid: window.pid).element(at: p), hit.pid == window.pid,
          !hit.isSecure, !app.isTerminated else { return failure("stale_target") }
    let poster = CGEventPoster()
    let target = PostTarget.process(window.pid)
    do {
        if request.action == "scroll" {
            try poster.post(OSEvent(.scroll, x: p.x, y: p.y, dy: dy), to: target)
        } else {
            let button: MouseButton = request.button == "right" ? .right : .left
            for count in 1...(request.button == "double" ? 2 : 1) {
                try poster.post(OSEvent(.mouseDown, x: p.x, y: p.y, button: button, clickState: count), to: target)
                try poster.post(OSEvent(.mouseUp, x: p.x, y: p.y, button: button, clickState: count), to: target)
            }
        }
        return ["ok": true, "posted": true]
    } catch { return failure("driver_failed") }
}

func shortcut(_ combo: String, app: NSRunningApplication) -> JSON {
    guard let keys = Keys.parseCombo(combo), let key = keys.last, !Keys.isModifier(key),
          keys.dropLast().allSatisfy({ Keys.isModifier($0) }), keys.count <= 5,
          let focused = AXNode.application(pid: app.processIdentifier).focused, focused.pid == app.processIdentifier,
          !focused.isSecure, !app.isTerminated else { return failure("input_unavailable") }
    KeyboardLayout.shared.warmUp()
    let poster = CGEventPoster()
    let flags = Keys.flags(for: keys.dropLast())
    do {
        for event in [OSEvent.Kind.keyDown, .keyUp] {
            try poster.post(OSEvent(event, key: key, flags: flags), to: .process(app.processIdentifier))
        }
        return ["ok": true, "posted": true]
    } catch { return failure("driver_failed") }
}
