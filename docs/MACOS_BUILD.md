# macOS Build Guide for Sales Copilot

## Prerequisites

- macOS 13.0 Ventura or later
- Xcode 15+ with command-line tools: `xcode-select --install`
- Node.js 18+ and pnpm: `npm install -g pnpm`
- For distribution: Apple Developer account + signing certificate

## Step 1: Compile the Native Audio Helper

```bash
cd native/mac
swift build -c release
cp .build/release/MacAudioCapture ../../resources/
```

Verify it runs:
```bash
./resources/MacAudioCapture --samplerate 16000
# It should print to stderr about ScreenCaptureKit or fallback
# Press Ctrl+C to stop
```

## Step 2: Grant Permissions

macOS will prompt for **Screen Recording** permission the first time the helper runs.

- Go to **System Settings > Privacy & Security > Screen Recording**
- Enable it for **Terminal** (during development) or **Sales Copilot** (production)

If using the AVAudioEngine fallback (no Zoom running), you'll also need **Microphone** permission.

## Step 3: Install Dependencies

```bash
pnpm install
```

## Step 4: Run in Development Mode

```bash
pnpm dev
```

The sidebar should appear at the right edge of your screen, visible across all Spaces.

## Step 5: Build for Distribution

### Unsigned build (local testing only):
```bash
pnpm build:mac
```

The DMG will be in the `dist/` directory.

### Signed + Notarized build (for distribution):

Set environment variables:
```bash
export CSC_LINK=/path/to/your/certificate.p12
export CSC_KEY_PASSWORD=your_certificate_password
export APPLE_ID=your@apple.id
export APPLE_ID_PASSWORD=your_app_specific_password
export APPLE_TEAM_ID=your_team_id
```

Then add the notarization hook in `package.json` under `build.mac`:
```json
"afterSign": "scripts/notarize.js"
```

Then build:
```bash
pnpm build:mac
```

## Step 6: Generate macOS Icon (Optional)

If you have a PNG icon at `resources/icon.png`:
```bash
mkdir icon.iconset
sips -z 16 16     resources/icon.png --out icon.iconset/icon_16x16.png
sips -z 32 32     resources/icon.png --out icon.iconset/icon_16x16@2x.png
sips -z 32 32     resources/icon.png --out icon.iconset/icon_32x32.png
sips -z 64 64     resources/icon.png --out icon.iconset/icon_32x32@2x.png
sips -z 128 128   resources/icon.png --out icon.iconset/icon_128x128.png
sips -z 256 256   resources/icon.png --out icon.iconset/icon_128x128@2x.png
sips -z 256 256   resources/icon.png --out icon.iconset/icon_256x256.png
sips -z 512 512   resources/icon.png --out icon.iconset/icon_256x256@2x.png
sips -z 512 512   resources/icon.png --out icon.iconset/icon_512x512.png
sips -z 1024 1024 resources/icon.png --out icon.iconset/icon_512x512@2x.png
iconutil -c icns icon.iconset -o build/icon.icns
rm -rf icon.iconset
```

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Zoom not found" in logs | The helper looks for bundle ID `us.zoom.xos`. Make sure you're running the standard Zoom client, not the web or PWA version. |
| No audio captured | Check System Settings > Privacy & Security > Screen Recording. The app (or Terminal in dev mode) must be listed and enabled. |
| Permission denied errors | The app must be code-signed for ScreenCaptureKit. In development, Terminal needs Screen Recording permission. |
| Build fails on M1/M2 Mac | `swift build -c release` targets native arm64 by default. The electron-builder config builds universal (x64 + arm64) DMGs. |
| Gatekeeper blocks the app | The app needs to be signed and notarized. For local testing, right-click > Open to bypass Gatekeeper. |
| Fallback to microphone | If Zoom isn't running, the helper falls back to AVAudioEngine (default input device). This requires Microphone permission. |

## Architecture Notes

- The macOS helper uses **ScreenCaptureKit** to capture Zoom's audio stream specifically (not the entire system audio)
- If Zoom isn't found, it falls back to **AVAudioEngine** on the default input device
- Audio is output as raw PCM 16kHz 16-bit mono via stdout
- The Electron app reads this stdout pipe and sends chunks to OpenAI Whisper
- The helper auto-restarts with exponential backoff if it crashes (max 3 retries)
