# Meeting Copilot — Final Architecture

## Decisions Locked

| Decision               | Choice                                              |
|------------------------|-----------------------------------------------------|
| STT Engine             | OpenAI Whisper API (cloud, batched 5s chunks)       |
| LLM for Suggestions    | OpenAI GPT-4o (streaming)                           |
| Question Classifier    | GPT-4o-mini (fast, cheap fallback for heuristics)   |
| Audio Capture          | System audio only (client voice)                    |
| macOS Audio            | BlackHole virtual driver + ffmpeg/avfoundation      |
| Windows Audio          | WASAPI loopback via ffmpeg/dshow                    |
| Distribution           | DMG (macOS) + EXE/NSIS (Windows)                    |
| Framework              | Electron 33 + Vite + React + TypeScript             |

---

## Data Flow — End to End

```
┌─────────────────────────────────────────────────────────────────────┐
│  MEETING APP (Zoom / Teams / Meet)                                  │
│  Client speaks → audio output to speakers                           │
└──────────────────────┬──────────────────────────────────────────────┘
                       │
          ┌────────────▼─────────────┐
          │  SYSTEM AUDIO CAPTURE    │
          │  macOS: BlackHole device  │
          │  Win:   WASAPI loopback   │
          │  Output: 16-bit PCM      │
          │          16kHz mono      │
          └────────────┬─────────────┘
                       │
          ┌────────────▼─────────────┐
          │  AUDIO BUFFER            │
          │  Ring buffer, 5s chunks  │
          │  0.5s overlap between    │
          │  chunks for continuity   │
          └────────────┬─────────────┘
                       │
          ┌────────────▼─────────────┐
          │  WHISPER API             │
          │  POST /v1/audio/         │
          │  transcriptions          │
          │  Model: whisper-1        │
          │  Format: verbose_json    │
          │  ~1-2s round trip        │
          └────────────┬─────────────┘
                       │
          ┌────────────▼─────────────┐
          │  TRANSCRIPT AGGREGATOR   │
          │  Dedup overlapping text  │
          │  Assign entry IDs        │
          │  Store in memory array   │
          └──────┬──────────┬────────┘
                 │          │
    ┌────────────▼──┐  ┌───▼──────────────────┐
    │  IPC → RENDER │  │  QUESTION DETECTOR   │
    │  transcript:  │  │  Stage 1: Regex/KW   │
    │  update       │  │  Stage 2: GPT-4o-mini│
    └───────────────┘  └───┬──────────────────┘
                           │ (if question detected)
                  ┌────────▼──────────────────┐
                  │  SUGGESTION ENGINE        │
                  │  GPT-4o streaming          │
                  │  System prompt includes:   │
                  │  - Product knowledge       │
                  │  - Last 3min transcript    │
                  │  - Question category       │
                  │  First token: ~500ms       │
                  │  Full response: ~2-3s      │
                  └────────┬──────────────────┘
                           │
              ┌────────────▼──────┐
              │  IPC → RENDER     │
              │  suggestion:stream│
              │  suggestion:new   │
              └───────────────────┘
```

---

## Latency Budget

| Stage                          | Target   | Notes                                    |
|--------------------------------|----------|------------------------------------------|
| Audio capture → buffer         | ~0ms     | Continuous streaming to ring buffer      |
| Buffer accumulation            | 5000ms   | Configurable chunk duration              |
| Whisper API round trip         | 1000-2000ms | Depends on chunk length + network     |
| Question detection (heuristic) | <1ms     | Regex matching, no API call              |
| Question detection (LLM)       | 200-400ms | GPT-4o-mini, only for ambiguous cases  |
| Suggestion first token         | 400-600ms | GPT-4o streaming                       |
| **Total: speech → suggestion** | **~7-8s** | From client finishes speaking           |

The ~7-8s end-to-end latency is acceptable because:
1. The rep needs a few seconds to process what the client said anyway
2. The suggestion streams in progressively (typing effect) — first words appear at ~7s
3. The alternative (local Whisper) would only save ~1s but add CPU load

---

## File Manifest

```
meeting-copilot/
├── electron/
│   ├── main.ts                       ← Window creation, tray, shortcuts, lifecycle
│   ├── preload.ts                    ← contextBridge API (type-safe IPC)
│   ├── ipc-handlers/
│   │   ├── audio.ts                  ← Device enumeration, start/stop capture
│   │   ├── transcription.ts          ← Wires audio → Whisper → question detect → suggestions
│   │   ├── ai-suggestions.ts         ← Accept/dismiss/regenerate actions
│   │   ├── window.ts                 ← Sidebar position, opacity, sizing
│   │   └── store.ts                  ← Settings persistence, API key security
│   ├── services/
│   │   ├── audio-capture.ts          ← Platform abstraction (macOS vs Windows)
│   │   ├── stt-client.ts             ← Whisper API client with chunking + overlap
│   │   ├── question-detector.ts      ← Heuristic + GPT-4o-mini question classification
│   │   └── suggestion-engine.ts      ← GPT-4o streaming suggestion generation
│   └── platform/
│       ├── audio-macos.ts            ← BlackHole/avfoundation via ffmpeg
│       └── audio-windows.ts          ← WASAPI loopback via ffmpeg/dshow
├── src/
│   ├── App.tsx                       ← Root component
│   ├── main.tsx                      ← React entry point
│   ├── components/
│   │   ├── TitleBar.tsx              ← Frameless window titlebar + timer
│   │   ├── StatusBar.tsx             ← Audio level meter + connection status
│   │   ├── ControlBar.tsx            ← Start/stop + device selector
│   │   ├── TranscriptPanel.tsx       ← Live transcript with auto-scroll
│   │   ├── SuggestionCard.tsx        ← Individual suggestion with actions
│   │   ├── SuggestionPanel.tsx       ← Suggestion list container
│   │   └── SettingsModal.tsx         ← API key, preferences, product knowledge
│   ├── hooks/
│   │   ├── useTranscript.ts          ← IPC → Zustand bridge for transcript
│   │   ├── useSuggestions.ts         ← IPC → Zustand bridge for suggestions
│   │   └── useAudioDevices.ts        ← Device enumeration + volume levels
│   ├── stores/
│   │   └── meeting-store.ts          ← Zustand: all client-side state
│   ├── styles/
│   │   └── globals.css               ← Tailwind + custom scrollbar + animations
│   └── types/
│       └── index.ts                  ← Shared types (used by both main + renderer)
├── build/
│   └── entitlements.mac.plist        ← macOS audio + network permissions
├── electron-builder.json             ← DMG + NSIS build config
├── index.html                        ← Renderer HTML with CSP
├── package.json
├── postcss.config.js
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## Setup Instructions

### 1. Install dependencies
```bash
cd meeting-copilot
npm install
```

### 2. macOS: Install BlackHole (for system audio capture)
```bash
brew install blackhole-2ch
```
Then in **Audio MIDI Setup**:
- Create a Multi-Output Device with your speakers + BlackHole 2ch
- Set the Multi-Output as your system output

### 3. Windows: Enable Stereo Mix
- Right-click speaker icon → Sound Settings → Recording devices
- Enable "Stereo Mix" (may need to show disabled devices)
- Or install VB-Audio Virtual Cable as an alternative

### 4. Configure API key
- Launch the app → Settings → paste your OpenAI API key
- Optionally paste your product knowledge / sales playbook

### 5. Run in development
```bash
npm run dev
```

### 6. Build for distribution
```bash
npm run build
npm run package:mac   # → release/Meeting Copilot.dmg
npm run package:win   # → release/Meeting Copilot Setup.exe
```

---

## Security Checklist (electron-base)

- [x] `contextIsolation: true` — renderer cannot access Node.js
- [x] `nodeIntegration: false` — no require() in renderer
- [x] No hardcoded encryption keys — uses `machineIdSync()`
- [x] API keys stored via `safeStorage` (OS keychain)
- [x] No direct `ipcRenderer` exposure — all through `contextBridge`
- [x] CSP headers in index.html — restricts connect-src to OpenAI
- [x] macOS hardened runtime + entitlements
- [x] Single instance lock — prevents duplicate windows
- [ ] Code signing (configure before production release)
- [ ] Notarization (macOS — configure Apple Developer credentials)

---

## Next Steps to Production

1. **Audio capture testing** — Test BlackHole + WASAPI loopback with actual Zoom/Teams calls
2. **Whisper accuracy tuning** — Experiment with chunk duration (3s vs 5s vs 8s) for best latency/accuracy tradeoff
3. **Product knowledge RAG** — For large playbooks, add vector search instead of stuffing entire text into GPT-4o context
4. **Analytics** — Track suggestion accept rate, detection accuracy, latency percentiles
5. **Onboarding wizard** — Guide first-time users through BlackHole install + audio device setup
6. **Code signing + notarization** — Required for macOS distribution outside the App Store
