// ZoomCaptionsReader (Windows) — UIA equivalent of the macOS Swift binary
//
// Reads live captions from Zoom on Windows using Microsoft UI Automation (UIA)
// via the FlaUI wrapper. Outputs the SAME JSON protocol as the macOS binary so
// the existing electron/services/zoom-caption-reader.ts works unchanged.
//
// Output JSON lines to stdout:
//   {"type":"status","status":"starting"}
//   {"type":"status","status":"connected"}
//   {"type":"speaker","name":"Jay Pandya","timestamp":1234567890}
//   {"type":"caption","text":"Hello, how are you?","timestamp":1234567890}
//   {"type":"error","message":"..."}

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.AutomationElements.Infrastructure;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;

namespace ZoomCaptionsReader
{

internal sealed class CaptionRow
{
    public string Speaker { get; }
    public string Text { get; }
    public CaptionRow(string speaker, string text) { Speaker = speaker; Text = text; }
}

internal static class Program
{
    private static readonly object _stdoutLock = new object();
    private static string _lastSpeaker = string.Empty;
    private static List<CaptionRow> _lastEmittedRows = new List<CaptionRow>();

    public static void Main(string[] args)
    {
        Console.OutputEncoding = Encoding.UTF8;

        EmitStatus("starting");
        Console.Error.WriteLine("[ZoomCaptions] Starting (polling every 0.5s)");

        using var automation = new UIA3Automation();

        while (true)
        {
            try
            {
                Process? zoom = FindZoomProcess();
                if (zoom == null)
                {
                    Thread.Sleep(500);
                    continue;
                }

                EmitStatus("connected");
                Console.Error.WriteLine($"[ZoomCaptions] Found Zoom (pid: {zoom.Id})");

                while (!zoom.HasExited)
                {
                    try
                    {
                        ReadCaptionsOnce(automation, zoom);
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine($"[ZoomCaptions] poll error: {ex.Message}");
                    }
                    Thread.Sleep(500);
                }

                Console.Error.WriteLine("[ZoomCaptions] Zoom exited, looking for new instance...");
                _lastSpeaker = string.Empty;
                _lastEmittedRows.Clear();
            }
            catch (Exception ex)
            {
                EmitError($"loop error: {ex.Message}");
                Thread.Sleep(1000);
            }
        }
    }

    // ──────────────────────────────────────────────────────────────────
    // Zoom process discovery
    // ──────────────────────────────────────────────────────────────────

    private static Process? FindZoomProcess()
    {
        var candidates = Process.GetProcessesByName("Zoom")
            .Where(p =>
            {
                try { return p.MainWindowHandle != IntPtr.Zero; }
                catch { return false; }
            })
            .ToList();

        if (candidates.Count == 0)
        {
            candidates = Process.GetProcesses()
                .Where(p => p.ProcessName.IndexOf("zoom", StringComparison.OrdinalIgnoreCase) >= 0
                            && p.ProcessName.IndexOf("CptHost", StringComparison.OrdinalIgnoreCase) < 0)
                .Where(p =>
                {
                    try { return p.MainWindowHandle != IntPtr.Zero; }
                    catch { return false; }
                })
                .ToList();
        }

        return candidates.FirstOrDefault();
    }

    // ──────────────────────────────────────────────────────────────────
    // Caption tree walk
    // ──────────────────────────────────────────────────────────────────

    private static void ReadCaptionsOnce(UIA3Automation automation, Process zoom)
    {
        var app = automation.FromHandle(zoom.MainWindowHandle);
        if (app == null) return;

        var captionContainer = FindCaptionContainer(app, depth: 0, maxDepth: 12);
        if (captionContainer == null) return;

        var rows = ExtractCaptionRows(captionContainer);
        if (rows.Count == 0) return;

        EmitNewRows(rows);
    }

    private static AutomationElement? FindCaptionContainer(AutomationElement element, int depth, int maxDepth)
    {
        if (depth > maxDepth) return null;

        try
        {
            var name = (element.Properties.Name.ValueOrDefault ?? string.Empty).ToLowerInvariant();
            var autoId = (element.Properties.AutomationId.ValueOrDefault ?? string.Empty).ToLowerInvariant();

            bool match = name.Contains("caption") || name.Contains("subtitle") || name.Contains("transcript")
                      || autoId.Contains("caption") || autoId.Contains("subtitle") || autoId.Contains("transcript");

            if (match)
            {
                var ct = element.Properties.ControlType.ValueOrDefault;
                if (ct == ControlType.Table || ct == ControlType.List ||
                    ct == ControlType.Pane  || ct == ControlType.Group ||
                    ct == ControlType.Window)
                {
                    return element;
                }
            }
        }
        catch
        {
            // ignore — some elements throw when accessing properties
        }

        try
        {
            foreach (var child in element.FindAllChildren())
            {
                var found = FindCaptionContainer(child, depth + 1, maxDepth);
                if (found != null) return found;
            }
        }
        catch
        {
            // tree walk failed; ignore
        }

        return null;
    }

    private static List<CaptionRow> ExtractCaptionRows(AutomationElement container)
    {
        var rows = new List<CaptionRow>();
        try
        {
            foreach (var rowEl in container.FindAllChildren())
            {
                string speaker = string.Empty;
                string text = string.Empty;

                CollectRowContents(rowEl, ref speaker, ref text, depth: 0);

                if (!string.IsNullOrWhiteSpace(text))
                {
                    rows.Add(new CaptionRow(
                        string.IsNullOrWhiteSpace(speaker) ? "Participant" : speaker,
                        text.Trim()
                    ));
                }
            }
        }
        catch
        {
            // container disappeared mid-read; safe to ignore
        }
        return rows;
    }

    private static void CollectRowContents(AutomationElement el, ref string speaker, ref string text, int depth)
    {
        if (depth > 6) return;

        try
        {
            var ct = el.Properties.ControlType.ValueOrDefault;
            var name = el.Properties.Name.ValueOrDefault ?? string.Empty;

            if (ct == ControlType.Image && string.IsNullOrEmpty(speaker))
            {
                if (!string.IsNullOrWhiteSpace(name)) speaker = name.Trim();
            }
            else if (ct == ControlType.Text)
            {
                if (!string.IsNullOrWhiteSpace(name))
                {
                    text = string.IsNullOrEmpty(text) ? name : text + " " + name;
                }
            }
            else
            {
                if (string.IsNullOrEmpty(text))
                {
                    var valuePattern = el.Patterns.Value.PatternOrDefault;
                    var v = valuePattern?.Value.ValueOrDefault;
                    if (!string.IsNullOrWhiteSpace(v)) text = v.Trim();
                }
            }
        }
        catch
        {
            // ignore
        }

        try
        {
            foreach (var child in el.FindAllChildren())
            {
                CollectRowContents(child, ref speaker, ref text, depth + 1);
            }
        }
        catch
        {
            // ignore
        }
    }

    // ──────────────────────────────────────────────────────────────────
    // Emit JSON to stdout (same protocol as macOS binary)
    // ──────────────────────────────────────────────────────────────────

    private static void EmitNewRows(List<CaptionRow> rows)
    {
        // Emit only rows that are NEW compared to the previous snapshot.
        int common = 0;
        int max = Math.Min(rows.Count, _lastEmittedRows.Count);
        while (common < max
               && rows[common].Speaker == _lastEmittedRows[common].Speaker
               && rows[common].Text == _lastEmittedRows[common].Text)
        {
            common++;
        }

        for (int i = common; i < rows.Count; i++)
        {
            var r = rows[i];

            if (r.Speaker != _lastSpeaker)
            {
                EmitSpeaker(r.Speaker);
                _lastSpeaker = r.Speaker;
            }

            EmitCaption(r.Text);
        }

        _lastEmittedRows = rows;
    }

    private static void EmitJson(object payload)
    {
        var json = JsonSerializer.Serialize(payload);
        lock (_stdoutLock)
        {
            Console.Out.WriteLine(json);
            Console.Out.Flush();
        }
    }

    private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private static void EmitStatus(string status) =>
        EmitJson(new { type = "status", status });

    private static void EmitSpeaker(string name) =>
        EmitJson(new { type = "speaker", name, timestamp = NowMs() });

    private static void EmitCaption(string text) =>
        EmitJson(new { type = "caption", text, timestamp = NowMs() });

    private static void EmitError(string message) =>
        EmitJson(new { type = "error", message });
}

}
