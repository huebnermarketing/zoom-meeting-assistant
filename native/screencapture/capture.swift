/**
 * ScreenCaptureKit Audio Capture — Swift helper
 *
 * Captures system audio using macOS 13+ ScreenCaptureKit API.
 * Outputs raw PCM audio (16-bit, 16kHz, mono) to stdout for the
 * Electron main process to read.
 *
 * Usage: ./capture [--list-apps] | [--capture]
 *
 * No drivers needed. Only requires "Screen Recording" permission
 * (automatically prompted by macOS on first use).
 */

import Foundation
import ScreenCaptureKit
import AVFoundation
import CoreMedia

// ─── List available audio sources ────────────────────────────────

func listApps() async {
    do {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)

        // List running applications
        var apps: [[String: Any]] = []
        for app in content.applications {
            apps.append([
                "name": app.applicationName,
                "bundleID": app.bundleIdentifier,
                "processID": app.processID
            ])
        }

        let jsonData = try JSONSerialization.data(withJSONObject: apps, options: .prettyPrinted)
        if let jsonString = String(data: jsonData, encoding: .utf8) {
            print(jsonString)
        }
    } catch {
        fputs("Error listing apps: \(error.localizedDescription)\n", stderr)
        exit(1)
    }
}

// ─── Capture system audio ────────────────────────────────────────

class AudioCapturer: NSObject, SCStreamDelegate, SCStreamOutput {
    var stream: SCStream?
    let outputSampleRate: Double = 16000
    let outputChannels: Int = 1

    func startCapture(excludeAppBundleID: String? = nil) async {
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)

            // Create a filter that captures the entire display audio
            let display = content.displays.first!
            let filter: SCContentFilter

            if let bundleID = excludeAppBundleID {
                // Exclude our own app from capture (so we don't capture our own output)
                let excludedApps = content.applications.filter { $0.bundleIdentifier == bundleID }
                filter = SCContentFilter(display: display, excludingApplications: excludedApps, exceptingWindows: [])
            } else {
                filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
            }

            // Configure stream for audio only
            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.excludesCurrentProcessAudio = true  // Don't capture our own audio
            config.sampleRate = 48000   // ScreenCaptureKit native rate
            config.channelCount = 2     // Will be downmixed to mono

            // Minimize video capture (we only want audio)
            config.width = 2
            config.height = 2
            config.minimumFrameInterval = CMTime(value: 1, timescale: 1) // 1 fps minimum

            stream = SCStream(filter: filter, configuration: config, delegate: self)

            try stream?.addStreamOutput(self, type: .audio, sampleHandlerQueue: .global(qos: .userInteractive))

            try await stream?.startCapture()
            fputs("[SCCapture] System audio capture started\n", stderr)

        } catch {
            fputs("[SCCapture] Error: \(error.localizedDescription)\n", stderr)
            exit(1)
        }
    }

    func stopCapture() async {
        try? await stream?.stopCapture()
        stream = nil
        fputs("[SCCapture] Capture stopped\n", stderr)
    }

    // ── SCStreamOutput — called for each audio buffer ────────────

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio else { return }
        guard let formatDesc = sampleBuffer.formatDescription else { return }

        let audioDesc = CMAudioFormatDescriptionGetStreamBasicDescription(formatDesc)?.pointee
        guard let desc = audioDesc else { return }

        // Get raw audio data
        guard let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }

        var length = 0
        var dataPointer: UnsafeMutablePointer<Int8>?
        CMBlockBufferGetDataPointer(blockBuffer, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &length, dataPointerOut: &dataPointer)

        guard let ptr = dataPointer, length > 0 else { return }

        // Convert float32 stereo 48kHz → int16 mono 16kHz
        let inputData = Data(bytes: ptr, count: length)
        let outputData = convertAudio(
            input: inputData,
            inputSampleRate: desc.mSampleRate,
            inputChannels: Int(desc.mChannelsPerFrame),
            outputSampleRate: outputSampleRate,
            outputChannels: outputChannels
        )

        // Write PCM to stdout — Electron reads this
        outputData.withUnsafeBytes { rawBuffer in
            if let baseAddr = rawBuffer.baseAddress {
                fwrite(baseAddr, 1, outputData.count, stdout)
                fflush(stdout)
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        fputs("[SCCapture] Stream stopped with error: \(error.localizedDescription)\n", stderr)
    }

    // ── Audio conversion: float32 → int16, resample, downmix ────

    func convertAudio(input: Data, inputSampleRate: Double, inputChannels: Int, outputSampleRate: Double, outputChannels: Int) -> Data {
        let bytesPerSample = 4 // float32
        let inputSampleCount = input.count / (bytesPerSample * inputChannels)

        // Downsample ratio
        let ratio = inputSampleRate / outputSampleRate
        let outputSampleCount = Int(Double(inputSampleCount) / ratio)

        var output = Data(count: outputSampleCount * 2) // int16 = 2 bytes

        input.withUnsafeBytes { inputRaw in
            let floatPtr = inputRaw.bindMemory(to: Float.self)

            output.withUnsafeMutableBytes { outputRaw in
                let int16Ptr = outputRaw.bindMemory(to: Int16.self)

                for i in 0..<outputSampleCount {
                    let srcIdx = Int(Double(i) * ratio)
                    guard srcIdx < inputSampleCount else { break }

                    // Downmix stereo to mono (average channels)
                    var sample: Float = 0
                    for ch in 0..<inputChannels {
                        let idx = srcIdx * inputChannels + ch
                        if idx < floatPtr.count {
                            sample += floatPtr[idx]
                        }
                    }
                    sample /= Float(inputChannels)

                    // Clamp and convert float32 (-1..1) → int16 (-32768..32767)
                    let clamped = max(-1.0, min(1.0, sample))
                    int16Ptr[i] = Int16(clamped * 32767.0)
                }
            }
        }

        return output
    }
}

// ─── Main entry point ────────────────────────────────────────────

let args = CommandLine.arguments

if args.contains("--list-apps") {
    Task {
        await listApps()
        exit(0)
    }
    RunLoop.current.run()

} else if args.contains("--capture") {
    let capturer = AudioCapturer()

    // Handle SIGTERM/SIGINT gracefully
    signal(SIGTERM) { _ in exit(0) }
    signal(SIGINT) { _ in exit(0) }

    Task {
        await capturer.startCapture(excludeAppBundleID: "com.meetingcopilot.app")
    }

    // Keep running
    RunLoop.current.run()

} else {
    fputs("Usage: capture --list-apps | --capture\n", stderr)
    exit(1)
}
