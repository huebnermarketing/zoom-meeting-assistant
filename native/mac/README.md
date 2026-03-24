# macOS Audio Capture Helper

ScreenCaptureKit-based audio capture for Zoom calls.

## Build

```bash
cd native/mac
swift build -c release
cp .build/release/MacAudioCapture ../../resources/
```

## Requirements

- macOS 13.0+ (Ventura)
- Xcode 15+
- Screen Recording permission

## Usage

```
MacAudioCapture --app zoom.us --samplerate 16000 --format pcm16
```

Audio is written to stdout as raw PCM16 bytes. Logs go to stderr.

Falls back to default input device if Zoom is not running.
