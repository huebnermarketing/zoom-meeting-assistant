/**
 * Zoom Caption Reader — Reads live captions from Zoom using Accessibility APIs
 *
 * APPROACH (v7 — AXTable row parsing with speaker names):
 *
 * Zoom's closed caption overlay uses an AXTable with this structure:
 *   [AXTable] "Closed caption subtitles"
 *     [AXRow]
 *       [AXImage] "Speaker Name"       ← speaker's profile pic, description = name
 *       [AXStaticText] "Caption text"   ← what they said
 *     [AXRow]
 *       [AXImage] "Jay Pandya"
 *       [AXStaticText] "We offer..."
 *
 * This gives us RELIABLE speaker attribution from the caption overlay itself
 * — no need for the Full Transcript panel (which requires Zoom Pro).
 *
 * Outputs JSON lines to stdout:
 *   {"type":"speaker","name":"Jay Pandya","timestamp":1234567890}
 *   {"type":"caption","text":"Hello, how are you?","timestamp":1234567890}
 *   {"type":"status","status":"connected"}
 */

import Cocoa
import ApplicationServices

struct CaptionRow {
    let speaker: String
    let text: String
}

var lastSpeakerName: String = ""
var knownZoomPid: pid_t = 0
var debugPollCount: Int = 0

// Track what we've already emitted to avoid duplicates
var lastEmittedRows: [CaptionRow] = []

// ─── Find Zoom process ───────────────────────────────────────────

func findZoomPid() -> pid_t? {
    for app in NSWorkspace.shared.runningApplications {
        let bid = app.bundleIdentifier ?? ""
        if bid.contains("zoom") || bid.contains("us.zoom") {
            // Only pick the main Zoom app, not helpers
            if bid == "us.zoom.xos" || bid == "us.zoom.videomeeting" {
                return app.processIdentifier
            }
        }
    }
    // Fallback: any zoom process with windows
    for app in NSWorkspace.shared.runningApplications {
        let bid = app.bundleIdentifier ?? ""
        if bid.contains("zoom") {
            return app.processIdentifier
        }
    }
    return nil
}

// ─── Find the AXTable containing captions ────────────────────────

func findCaptionTable(element: AXUIElement, depth: Int = 0) -> AXUIElement? {
    if depth > 10 { return nil }

    var roleRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXRoleAttribute as CFString, &roleRef)
    let role = roleRef as? String ?? ""

    // Look for AXTable or AXScrollArea with caption-related description
    if role == "AXTable" {
        var descRef: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXDescriptionAttribute as CFString, &descRef)
        let desc = (descRef as? String ?? "").lowercased()

        if desc.contains("caption") || desc.contains("subtitle") || desc.contains("transcript") {
            return element
        }

        // Also check title
        var titleRef: CFTypeRef?
        AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &titleRef)
        let title = (titleRef as? String ?? "").lowercased()

        if title.contains("caption") || title.contains("subtitle") || title.contains("transcript") {
            return element
        }
    }

    // Recurse into children
    var childrenRef: CFTypeRef?
    AXUIElementCopyAttributeValue(element, kAXChildrenAttribute as CFString, &childrenRef)
    if let children = childrenRef as? [AXUIElement] {
        for child in children {
            if let found = findCaptionTable(element: child, depth: depth + 1) {
                return found
            }
        }
    }

    return nil
}

// ─── Parse caption rows from the AXTable ─────────────────────────
// Each row has: [AXImage description="SpeakerName"] [AXStaticText value="caption text"]

func parseCaptionRows(table: AXUIElement) -> [CaptionRow] {
    var rows: [CaptionRow] = []

    var rowsRef: CFTypeRef?
    AXUIElementCopyAttributeValue(table, kAXRowsAttribute as CFString, &rowsRef)

    // Try AXRows first, then AXChildren
    let rowElements: [AXUIElement]
    if let r = rowsRef as? [AXUIElement] {
        rowElements = r
    } else {
        var childrenRef: CFTypeRef?
        AXUIElementCopyAttributeValue(table, kAXChildrenAttribute as CFString, &childrenRef)
        rowElements = (childrenRef as? [AXUIElement]) ?? []
    }

    for row in rowElements {
        var roleRef: CFTypeRef?
        AXUIElementCopyAttributeValue(row, kAXRoleAttribute as CFString, &roleRef)
        let role = roleRef as? String ?? ""

        if role != "AXRow" && role != "AXGroup" { continue }

        // Get all children of this row
        var cellChildrenRef: CFTypeRef?
        AXUIElementCopyAttributeValue(row, kAXChildrenAttribute as CFString, &cellChildrenRef)
        guard let cellChildren = cellChildrenRef as? [AXUIElement] else { continue }

        var speaker = ""
        var captionText = ""

        for cell in cellChildren {
            var cellChildrenRef2: CFTypeRef?
            AXUIElementCopyAttributeValue(cell, kAXChildrenAttribute as CFString, &cellChildrenRef2)
            let innerElements = (cellChildrenRef2 as? [AXUIElement]) ?? [cell]

            for elem in innerElements {
                var elemRoleRef: CFTypeRef?
                AXUIElementCopyAttributeValue(elem, kAXRoleAttribute as CFString, &elemRoleRef)
                let elemRole = elemRoleRef as? String ?? ""

                if elemRole == "AXImage" {
                    // Speaker name is in the description of the AXImage (profile pic)
                    var descRef: CFTypeRef?
                    AXUIElementCopyAttributeValue(elem, kAXDescriptionAttribute as CFString, &descRef)
                    let desc = (descRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    if !desc.isEmpty { speaker = desc }

                    // Also check title (some Zoom versions use title)
                    if speaker.isEmpty {
                        var titleRef: CFTypeRef?
                        AXUIElementCopyAttributeValue(elem, kAXTitleAttribute as CFString, &titleRef)
                        let title = (titleRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                        if !title.isEmpty { speaker = title }
                    }

                    // Also check value
                    if speaker.isEmpty {
                        var valRef: CFTypeRef?
                        AXUIElementCopyAttributeValue(elem, kAXValueAttribute as CFString, &valRef)
                        let val = (valRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                        if !val.isEmpty { speaker = val }
                    }
                }

                if elemRole == "AXStaticText" {
                    var valRef: CFTypeRef?
                    AXUIElementCopyAttributeValue(elem, kAXValueAttribute as CFString, &valRef)
                    let val = (valRef as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    if !val.isEmpty { captionText = val }
                }
            }
        }

        if !captionText.isEmpty {
            rows.append(CaptionRow(speaker: speaker, text: captionText))
        }
    }

    return rows
}

// ─── Output helpers ──────────────────────────────────────────────

func output(_ dict: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict),
       let str = String(data: data, encoding: .utf8) {
        print(str)
        fflush(stdout)
    }
}

// ─── Main ────────────────────────────────────────────────────────

let trusted = AXIsProcessTrustedWithOptions(
    [kAXTrustedCheckOptionPrompt.takeUnretainedValue(): true] as CFDictionary
)
if !trusted {
    output(["type": "status", "status": "permission_needed",
            "message": "Grant Accessibility permission in System Settings"])
}

fputs("[ZoomCaptions] Starting (polling every 0.5s)\n", stderr)
output(["type": "status", "status": "starting"])

signal(SIGTERM) { _ in exit(0) }
signal(SIGINT) { _ in exit(0) }

// Poll for captions
Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
    guard let pid = findZoomPid() else { return }

    if knownZoomPid != pid {
        knownZoomPid = pid
        output(["type": "status", "status": "connected", "app": "zoom"])
        fputs("[ZoomCaptions] Found Zoom (pid: \(pid))\n", stderr)
    }

    let app = AXUIElementCreateApplication(pid)
    var windowsRef: CFTypeRef?
    AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &windowsRef)
    guard let windows = windowsRef as? [AXUIElement] else { return }

    // Find the caption table in any window
    var captionTable: AXUIElement? = nil
    for window in windows {
        if let table = findCaptionTable(element: window) {
            captionTable = table
            break
        }
    }

    guard let table = captionTable else { return }

    // Parse all rows from the caption table
    let currentRows = parseCaptionRows(table: table)
    if currentRows.isEmpty { return }

    // Compare with last emitted rows to find NEW entries
    // Strategy: Match from the end — new rows appear at the bottom
    let lastCount = lastEmittedRows.count
    let currentCount = currentRows.count

    // Find new rows by checking what changed
    var newStartIndex = 0

    if lastCount > 0 && currentCount >= lastCount {
        // Check if the last known rows still match at the start of current rows
        // (Zoom may rewrite text as it refines the caption)
        var matched = false
        for offset in 0...min(currentCount - 1, currentCount - lastCount + 2) {
            var allMatch = true
            for j in 0..<lastCount {
                let checkIdx = offset + j
                if checkIdx >= currentCount { allMatch = false; break }
                // Check if text matches (speaker might change slightly)
                if currentRows[checkIdx].text != lastEmittedRows[j].text {
                    allMatch = false
                    break
                }
            }
            if allMatch {
                newStartIndex = offset + lastCount
                matched = true
                break
            }
        }

        if !matched {
            // Text was rewritten — check if the LAST row changed (common with live captions)
            if currentCount == lastCount {
                // Same count — check if last row text changed (live updating)
                let lastCurrent = currentRows[currentCount - 1]
                let lastPrev = lastEmittedRows[lastCount - 1]
                if lastCurrent.text != lastPrev.text {
                    // Last row updated — emit it as updated caption
                    newStartIndex = currentCount - 1
                } else {
                    newStartIndex = currentCount // nothing new
                }
            } else {
                // Different count and no match — emit everything new
                newStartIndex = max(0, currentCount - max(1, currentCount - lastCount))
            }
        }
    } else if lastCount == 0 {
        // First time — emit all rows
        newStartIndex = 0
    }

    // Emit new rows
    for i in newStartIndex..<currentCount {
        let row = currentRows[i]
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Emit speaker change
        if !row.speaker.isEmpty && row.speaker != lastSpeakerName {
            lastSpeakerName = row.speaker
            output(["type": "speaker", "name": row.speaker, "timestamp": timestamp])
            fputs("[ZoomCaptions] 🎤 Speaker → \"\(row.speaker)\"\n", stderr)
        }

        // Emit caption
        output(["type": "caption", "text": row.text, "timestamp": timestamp])
        fputs("[ZoomCaptions] Caption: \"\(row.text)\"\n", stderr)
    }

    // Update last emitted
    lastEmittedRows = currentRows
}

RunLoop.current.run()
