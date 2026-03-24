# Windows Audio Capture Helper

WASAPI loopback capture using NAudio.

## Build

```bash
cd native/windows
dotnet publish -c Release -r win-x64 --self-contained true
cp bin/Release/net8.0/win-x64/publish/AudioCapture.exe ../../resources/
```

## Requirements

- .NET 8 SDK
- Windows 10/11

## Usage

```
AudioCapture.exe --samplerate 16000 --channels 1 --format pcm16 --mode loopback
```

Audio is written to stdout as raw PCM16 bytes. Logs go to stderr.
