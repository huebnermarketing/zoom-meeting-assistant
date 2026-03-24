# Sales Copilot — AI-Powered Zoom Call Assistant

Real-time AI assistant that listens to your Zoom calls, transcribes what the prospect says, and suggests what you should say next — all running locally on your machine.

---

## Quick Start (Windows)

```bash
# 1. Clone the repo
git clone https://github.com/huebnermarketing/zoom-meeting-assistant.git
cd zoom-meeting-assistant

# 2. Install dependencies
pnpm install

# 3. Compile the native audio helper (requires .NET 8 SDK)
cd native/windows
dotnet publish -c Release -r win-x64 --self-contained true
cp bin/Release/net8.0/win-x64/publish/AudioCapture.exe ../../resources/
cd ../..

# 4. Run the app
pnpm dev
```

On first launch, enter your OpenAI API key and company info. Then click **Start Listening** during a Zoom call.

---

## Quick Start (macOS)

### Prerequisites

- macOS 13.0 Ventura or later
- Xcode 15+ with command-line tools
- Node.js 18+ and pnpm

```bash
# 1. Install Xcode command-line tools (if not already installed)
xcode-select --install

# 2. Install pnpm (if not already installed)
npm install -g pnpm

# 3. Clone the repo
git clone https://github.com/huebnermarketing/zoom-meeting-assistant.git
cd zoom-meeting-assistant

# 4. Install dependencies
pnpm install

# 5. Compile the native audio helper
cd native/mac
swift build -c release
cp .build/release/MacAudioCapture ../../resources/
cd ../..

# 6. Run the app
pnpm dev
```

### macOS Permissions

When you first click **Start Listening**, macOS will ask for permissions:

1. **Screen Recording** — required for ScreenCaptureKit to capture Zoom audio
   - Go to **System Settings > Privacy & Security > Screen Recording**
   - Enable it for **Terminal** (development) or **Sales Copilot** (production build)

2. **Microphone** (fallback only) — used when Zoom is not detected
   - Go to **System Settings > Privacy & Security > Microphone**
   - Enable it for the app

### macOS Build for Distribution

```bash
# Unsigned DMG (local testing)
pnpm build:mac

# The DMG will be in the dist/ directory
# Double-click to install, drag Sales Copilot to Applications
```

For signed + notarized builds (required to distribute to other Macs):

```bash
# Set signing credentials
export CSC_LINK=/path/to/certificate.p12
export CSC_KEY_PASSWORD=your_password
export APPLE_ID=your@apple.id
export APPLE_ID_PASSWORD=your_app_specific_password
export APPLE_TEAM_ID=your_team_id

# Build signed + notarized DMG
pnpm build:mac
```

### macOS Troubleshooting

| Problem | Solution |
|---------|----------|
| "Zoom not found" in logs | Make sure you're running the standard Zoom client (not web/PWA). The app looks for bundle ID `us.zoom.xos`. |
| No audio captured | Enable Screen Recording permission in System Settings for Terminal or Sales Copilot. |
| Gatekeeper blocks the app | Right-click the app > Open to bypass. For distribution, the app must be signed and notarized. |
| Build fails on M1/M2/M3 Mac | `swift build -c release` targets native arm64. The DMG build supports both x64 and arm64. |
| Fallback to microphone | If Zoom isn't running, audio capture falls back to default input device. Grant Microphone permission. |

---

## How It Works

```
You open Zoom + Sales Copilot side by side
         |
Click "Start Listening"
         |
         v
Native helper captures system/Zoom audio
         | (PCM 16kHz mono)
         v
OpenAI Whisper transcribes speech to text
         | (with silence + hallucination filtering)
         v
Transcript appears in sidebar
         |
         +-- Is it a question, objection, or buying signal?
         |       |
         |       v
         |   OpenAI GPT generates a suggestion
         |       |
         |       v
         |   "They asked: ..."
         |   "Say this: ..."
         |
         +-- Is it just filler/small talk?
                 |
                 v
             Skipped (no card shown)
```

---

## Features

- **Real-time transcription** — see what the prospect says as they speak
- **Smart suggestions** — AI only suggests when the prospect asks something that needs a response
- **Company policy knowledge** — AI answers are grounded in your company's actual policies
- **"They Asked / Say This" format** — cards tell you exactly what to say
- **Click to copy** — click any suggestion card to copy the response to clipboard
- **Local storage** — all sessions, transcripts, and suggestions saved to local SQLite
- **Encrypted settings** — API keys encrypted with machine-specific key
- **Always on top** — sidebar stays visible over Zoom

---

## Project Structure

```
zoom-copilot/
├── src/
│   ├── main/           ← Electron main process (Node.js)
│   │   ├── capture/    ← Audio capture (Windows + macOS)
│   │   ├── services/   ← Whisper transcription, GPT suggestions
│   │   ├── db/         ← SQLite database + repositories
│   │   ├── ipc/        ← IPC handlers
│   │   └── store/      ← Encrypted settings
│   ├── renderer/       ← React UI (sidebar, cards, settings)
│   └── preload/        ← Secure IPC bridge
├── native/
│   ├── windows/        ← C# WASAPI loopback audio capture
│   └── mac/            ← Swift ScreenCaptureKit audio capture
└── docs/               ← Platform-specific build guides
```

---

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Desktop | Electron 28+ |
| Language | TypeScript (strict) |
| UI | React 18 + Tailwind CSS |
| State | Zustand |
| Transcription | OpenAI Whisper API |
| AI Suggestions | OpenAI GPT API |
| Audio (Windows) | C# / NAudio WASAPI loopback |
| Audio (macOS) | Swift / ScreenCaptureKit |
| Database | better-sqlite3 (local SQLite) |
| Settings | electron-store (encrypted) |

---

## Scripts

```bash
pnpm dev           # Run in development mode
pnpm build         # Production build (current platform)
pnpm build:win     # Windows NSIS installer
pnpm build:mac     # macOS DMG (universal: Intel + Apple Silicon)
pnpm typecheck     # TypeScript type checking
```
