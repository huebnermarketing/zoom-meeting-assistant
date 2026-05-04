/**
 * Debug script — dumps ALL text from Zoom's accessibility tree
 * to understand what elements exist and their content.
 */

import Cocoa
import ApplicationServices

func findZoomPid() -> pid_t? {
    for app in NSWorkspace.shared.runningApplications {
        let bid = app.bundleIdentifier ?? ""
        if bid.contains("zoom") || bid.contains("us.zoom") {
            return app.processIdentifier
        }
    }
    return nil
}

func extractAllText(element: AXUIElement, depth: Int = 0, maxDepth: Int = 25) -> [(text: String, role: String, depth: Int)] {
    if depth > maxDepth { return [] }
    var results: [(String, String, Int)] = []

    var roleRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &roleRef)
    let role = roleRef as? String ?? ""

    var valueRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXValueAttribute as CFString, &valueRef)
    let value = (valueRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

    var titleRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &titleRef)
    let title = (titleRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

    var descRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXDescriptionAttribute as CFString, &descRef)
    let desc = (descRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

    let text = value.isEmpty ? (title.isEmpty ? desc : title) : value
    if !text.isEmpty {
        let indent = String(repeating: "  ", count: depth)
        results.append(("\(indent)[\(role)] \(text)", role, depth))
    }

    var childrenRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &childrenRef)
    if let children = childrenRef as? [AXUIElement] {
        for child in children {
            results.append(contentsOf: extractAllText(element: child, depth: depth + 1, maxDepth: maxDepth))
        }
    }

    return results
}

// Check accessibility
let trusted = AXIsProcessTrustedWithOptions(
    [kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary
)
if !trusted {
    fputs("⚠️  Accessibility permission needed\n", stderr)
}

guard let pid = findZoomPid() else {
    fputs("❌ Zoom not running\n", stderr)
    exit(1)
}
fputs("✅ Found Zoom (pid: \(pid))\n", stderr)

let app = AXUIElementCreateApplication(pid)
var windowsRef: CFTypeRef?
AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &windowsRef)
guard let windows = windowsRef as? [AXUIElement] else {
    fputs("❌ No windows found\n", stderr)
    exit(1)
}

fputs("Found \(windows.count) window(s)\n\n", stderr)

for (i, window) in windows.enumerated() {
    var titleRef: CFTypeRef?
    AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleRef)
    let winTitle = titleRef as? String ?? "(untitled)"
    print("=== Window \(i): \(winTitle) ===")

    let allTexts = extractAllText(element: window)
    for (text, _, _) in allTexts {
        print(text)
    }
    print("")
}
