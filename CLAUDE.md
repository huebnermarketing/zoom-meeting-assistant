# CLAUDE.md — Sales Copilot

> Read this file completely before touching any code. It is the single source of truth for this project.

---

## What this is

A single Electron desktop app for a sales team. The rep opens it alongside Zoom. The app captures system audio, transcribes what the prospect says in real time using Deepgram, generates AI suggestions using Claude, and shows them in a floating sidebar.

**There is no backend server. No ports. No Docker. No separate process to run.**
Everything runs inside the one Electron app on the rep's machine.

---

## The flow — end to end

```
Rep opens Zoom (normal)
       +
Rep opens Sales Copilot app (one click)
       |
       v
Electron main process starts
       |
       ├── Runs DB migrations on local SQLite file
       ├── Loads settings from encrypted electron-store
       └── Opens sidebar window (right edge of screen, always on top)
       |
Rep clicks "Start Listening"
       |
       v
src/main/capture/index.ts
  → detects platform (win32 or darwin)
  → spawns native helper as child process
  → reads raw PCM audio from helper's stdout
       |
       v (PCM chunks every ~250ms)
src/main/services/deepgram.service.ts
  → streams PCM to Deepgram live API
  → receives transcript events back
  → emits TranscriptLine objects
       |
       v (on is_final + speech_final, prospect speaker only)
src/main/services/claude.service.ts
  → builds prompt from settings + transcript context
  → calls Claude API (claude-sonnet-4-6)
  → validates JSON response with Zod
  → returns Suggestion object
       |
       v (both transcript and suggestion)
src/main/ipc/index.ts
  → mainWindow.webContents.send('transcript:new', ...)
  → mainWindow.webContents.send('suggestion:new', ...)
       |
       v
src/renderer/src/store/copilot.store.ts (Zustand)
  → addTranscript(), addSuggestion()
       |
       v
React components re-render
  → TranscriptFeed shows new line
  → SuggestionCard slides in at top of list
```

---

## Project structure

```
zoom-copilot/
├── src/
│   ├── main/              ← Electron main process (Node.js)
│   │   ├── index.ts       ← app entry, lifecycle
│   │   ├── windows.ts     ← BrowserWindow creation
│   │   ├── tray.ts        ← system tray
│   │   ├── ipc/           ← all IPC handlers
│   │   ├── capture/       ← audio capture (platform routing + native spawn)
│   │   ├── services/      ← deepgram, claude, session orchestrator
│   │   ├── db/            ← better-sqlite3, migrations, repositories
│   │   ├── store/         ← electron-store encrypted settings
│   │   └── utils/         ← logger, errors
│   ├── renderer/          ← React UI (Electron renderer process)
│   │   └── src/
│   │       ├── components/Sidebar/     ← StatusBar, SuggestionCard, TranscriptFeed
│   │       ├── components/Settings/   ← FirstRunSetup, SettingsPanel
│   │       ├── store/copilot.store.ts  ← Zustand
│   │       └── hooks/                 ← useIPC, useSession
│   └── preload/index.ts   ← contextBridge (safe IPC bridge)
├── native/
│   ├── windows/AudioCapture.cs        ← C# WASAPI loopback
│   └── mac/MacAudioCapture.swift      ← Swift ScreenCaptureKit
├── src/types/index.ts     ← ALL TypeScript interfaces
└── CLAUDE.md
```

---

## Tech stack

| Layer | Library | Notes |
|---|---|---|
| Desktop | Electron 28+ | electron-vite for builds |
| Language | TypeScript strict | No `any` ever |
| UI | React 18 + Tailwind CSS | In renderer process |
| State | Zustand | renderer only |
| Audio (Win) | NAudio via C# | WASAPI loopback → stdout pipe |
| Audio (Mac) | ScreenCaptureKit via Swift | Per-app audio → stdout pipe |
| Transcription | @deepgram/sdk | Live streaming |
| AI | @anthropic-ai/sdk | claude-sonnet-4-6 |
| Database | better-sqlite3 | Local file, no server |
| Settings | electron-store | Encrypted with machine ID |
| Logging | electron-log | Writes to ~/Library/Logs or AppData |

---

## IPC channels — complete reference

```
RENDERER → MAIN (ipcMain.handle / ipcRenderer.invoke):
  capture:start     { sessionId: string }          → void
  capture:stop      none                            → void
  settings:get      none                            → Settings
  settings:save     Partial<Settings>               → void
  session:history   { limit: number }               → Session[]

MAIN → RENDERER (webContents.send / ipcRenderer.on):
  transcript:new    TranscriptLine
  suggestion:new    Suggestion
  capture:status    CaptureStatus
  session:saved     { sessionId: string }
```

---

## TypeScript types — canonical definitions

```typescript
// All in src/types/index.ts — import from here everywhere

interface Settings {
  deepgramApiKey: string
  anthropicApiKey: string
  companyName: string
  productDescription: string
  topObjections: string
  repName: string
  speakerMap: { rep: number; prospect: number }
  isFirstRun: boolean
}

interface TranscriptLine {
  id: string
  sessionId: string
  speaker: number
  speakerLabel: 'rep' | 'prospect'
  text: string
  isFinal: boolean
  speechFinal: boolean
  confidence: number
  timestamp: Date
}

interface Suggestion {
  id: string
  sessionId: string
  type: 'objection' | 'question' | 'buying_signal' | 'small_talk' | 'general'
  urgency: 'high' | 'medium' | 'low'
  headline: string       // max 8 words
  suggestion: string     // 1-2 sentences the rep can say verbatim
  bullets: string[]      // 1-3 supporting points, max 8 words each
  followUp: string       // next recommended action
  triggeredBy: string    // the prospect text that triggered this
  latencyMs: number
  timestamp: Date
}

interface CaptureStatus {
  status: 'idle' | 'connecting' | 'active' | 'error' | 'stopped'
  message?: string
}

type CopilotEvent =
  | { type: 'transcript'; data: TranscriptLine }
  | { type: 'suggestion'; data: Suggestion }
  | { type: 'status'; data: CaptureStatus }
```

---

## Deepgram config — use exactly this

```typescript
{
  model: 'nova-2',
  language: 'en-US',
  smart_format: true,
  punctuate: true,
  diarize: true,
  interim_results: true,
  utterance_end_ms: 1200,
  vad_events: true,
}
```

Only trigger Claude when ALL of these are true:
- transcript.is_final === true
- transcript.speech_final === true
- speaker number matches settings.speakerMap.prospect
- At least 3 seconds have passed since the last Claude call for this session

---

## Claude API — prompt and validation

Model: `claude-sonnet-4-6`
Max tokens: 500
Timeout: 8 seconds

The system prompt is built from settings at session start. It must tell Claude to output ONLY valid JSON matching the Suggestion interface. No markdown. No code fences. No explanation text.

Validate Claude's response with Zod. If validation fails, return this safe fallback:
```typescript
{
  type: 'general',
  urgency: 'low',
  headline: 'Listen carefully and take notes',
  suggestion: 'Continue listening. A suggestion will appear shortly.',
  bullets: [],
  followUp: 'Ask an open-ended question to keep the conversation going',
  triggeredBy: prospectText,
  latencyMs: elapsed,
  timestamp: new Date(),
  id: uuid(),
  sessionId
}
```

---

## Database — SQLite file location

```
macOS:   ~/Library/Application Support/zoom-copilot/copilot.db
Windows: C:\Users\{name}\AppData\Roaming\zoom-copilot\copilot.db
```

Use `app.getPath('userData')` to get this path — never hardcode it.

Tables: sessions, transcripts, suggestions
All timestamps stored as INTEGER (Unix ms).
bullets stored as TEXT (JSON.stringify'd array).

---

## Native helper — how it's loaded

In production: helpers are bundled into the app's resources folder via electron-builder extraResources.

In development: helpers must be compiled manually and placed in:
- `resources/AudioCapture.exe` (Windows)
- `resources/MacAudioCapture` (macOS)

Use `app.isPackaged` to determine the correct path:
```typescript
const helperPath = app.isPackaged
  ? path.join(process.resourcesPath, helperName)
  : path.join(__dirname, '../../resources', helperName)
```

---

## Error handling rules

1. Every async function has try/catch
2. Caught errors go to logger.error({ err, sessionId })
3. User-visible errors are sent via IPC as capture:status { status: 'error', message: '...' }
4. Native helper crashes: auto-restart with backoff (1s, 2s, 4s) — max 3 attempts, then send error status
5. Deepgram drops: attempt one reconnect, emit error status if fails
6. Claude failures or timeouts: return fallback suggestion, do not crash session

---

## Settings encryption

Key: derived from `machineIdSync({ original: true })` via node-machine-id
This ties the encrypted settings to this specific machine.
Never log the encryption key, API keys, or any secrets.
Mask API keys in logs: show only first 8 chars + "..."

---

## Window behavior

Sidebar window:
- Always on top (above Zoom)
- Positioned at right edge of primary display
- Stays visible even when Zoom is in focus
- Cannot be minimized below Zoom

On macOS: use setVisibleOnAllWorkspaces(true) so it stays on top across Spaces.

---

## First run flow

1. App opens → checks settings.isFirstRun
2. If true: renderer shows FirstRunSetup (not the sidebar)
3. User fills in API keys + company info, clicks Save
4. Main process saves to electron-store, sets isFirstRun=false
5. Renderer transitions to Sidebar view
6. All future launches go directly to Sidebar

---

## Common mistakes — avoid all of these

| Wrong | Right |
|---|---|
| console.log() | logger.info() / logger.error() |
| Any TypeScript type | Proper interface from src/types/index.ts |
| Calling Claude on every transcript | Only on is_final + speech_final + prospect + 3s rate limit |
| Blocking main process with sync I/O | Everything async, non-blocking |
| Hardcoding paths | Use app.getPath(), app.isPackaged |
| HTTP between main and renderer | Electron IPC only |
| PostgreSQL | better-sqlite3 only |
| Letting native helper die silently | Auto-restart with backoff, emit status error |
| Forgetting macOS entitlements | ScreenCaptureKit requires screen-capture entitlement |

---

## Dev commands

```bash
pnpm install           # install all deps
pnpm dev               # run in development mode
pnpm build             # production build
pnpm build:win         # Windows installer
pnpm build:mac         # macOS DMG
pnpm typecheck         # check types without building
```

Native helpers must be compiled separately before running:
```bash
# Windows (run on Windows machine):
cd native/windows && dotnet publish -c Release -r win-x64 --self-contained true
cp bin/Release/net8.0/win-x64/publish/AudioCapture.exe ../../resources/

# macOS:
cd native/mac && swift build -c release
cp .build/release/MacAudioCapture ../../resources/
```

---

## Out of scope — do not build these

- Multi-user login / authentication
- Cloud sync or remote dashboard
- Web version
- CRM integrations (Salesforce, HubSpot)
- Mobile app
- Zoom SDK or Zoom Apps platform
- Recall.ai or any third-party audio service
- Docker or cloud deployment