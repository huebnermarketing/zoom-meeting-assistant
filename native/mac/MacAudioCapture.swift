import Foundation
import ScreenCaptureKit
import AVFoundation
import CoreMedia

@available(macOS 13.0, *)
class AudioCapturer: NSObject, SCStreamOutput {
    private var stream: SCStream?
    private let stdout = FileHandle.standardOutput
    private let sampleRate: Int

    init(sampleRate: Int) {
        self.sampleRate = sampleRate
        super.init()
    }

    func start() async throws {
        let content = try await SCShareableContent.current

        // Find Zoom application
        let zoomApp = content.applications.first { app in
            app.bundleIdentifier == "us.zoom.xos"
        }

        guard let app = zoomApp else {
            FileHandle.standardError.write("Zoom not found, using default input\n".data(using: .utf8)!)
            try startFallbackCapture()
            return
        }

        let filter = SCContentFilter(desktopIndependentWindow: content.windows.first { $0.owningApplication == app } ?? content.windows[0])

        let config = SCStreamConfiguration()
        config.capturesAudio = true
        config.sampleRate = sampleRate
        config.channelCount = 1
        config.excludesCurrentProcessAudio = false

        stream = SCStream(filter: filter, configuration: config, delegate: nil)
        try stream?.addStreamOutput(self, type: .audio, sampleHandlerQueue: .global())
        try await stream?.startCapture()

        FileHandle.standardError.write("ScreenCaptureKit capture started\n".data(using: .utf8)!)
    }

    private func startFallbackCapture() throws {
        FileHandle.standardError.write("Falling back to AVAudioEngine default input\n".data(using: .utf8)!)

        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(sampleRate), channels: 1, interleaved: true)!

        inputNode.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }
            if let channelData = buffer.int16ChannelData {
                let frameLength = Int(buffer.frameLength)
                let data = Data(bytes: channelData[0], count: frameLength * 2)
                self.stdout.write(data)
            }
        }

        try engine.start()
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio else { return }
        guard let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return }

        let length = CMBlockBufferGetDataLength(blockBuffer)
        var data = Data(count: length)
        data.withUnsafeMutableBytes { rawBuffer in
            if let baseAddress = rawBuffer.baseAddress {
                CMBlockBufferCopyDataBytes(blockBuffer, atOffset: 0, dataLength: length, destination: baseAddress)
            }
        }

        stdout.write(data)
    }

    func stop() async {
        try? await stream?.stopCapture()
        stream = nil
    }
}

// Parse arguments
var sampleRate = 16000

let args = CommandLine.arguments
for i in 0..<args.count {
    if args[i] == "--samplerate" && i + 1 < args.count {
        sampleRate = Int(args[i + 1]) ?? 16000
    }
}

// Handle SIGINT
signal(SIGINT) { _ in
    FileHandle.standardError.write("Shutting down...\n".data(using: .utf8)!)
    exit(0)
}

if #available(macOS 13.0, *) {
    let capturer = AudioCapturer(sampleRate: sampleRate)

    Task {
        do {
            try await capturer.start()
        } catch {
            FileHandle.standardError.write("Error: \(error.localizedDescription)\n".data(using: .utf8)!)
            exit(1)
        }
    }

    RunLoop.main.run()
} else {
    FileHandle.standardError.write("macOS 13.0+ required for ScreenCaptureKit\n".data(using: .utf8)!)
    exit(1)
}
