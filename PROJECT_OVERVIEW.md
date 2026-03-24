# Sales Copilot - Project Overview Document

> Reference document for FRD/BRD preparation

---

## 1. Project Summary

| Field | Detail |
|---|---|
| **Project Name** | Sales Copilot (Zoom AI Assistant) |
| **Type** | Desktop Application (Electron) |
| **Target Users** | Sales team representatives at Rivulet IQ Pvt Ltd (White Label IQ) |
| **Platform** | Windows (primary), macOS (secondary) |
| **Deployment** | Fully local — no backend server, no cloud infrastructure |
| **API Dependencies** | OpenAI (Whisper for transcription, GPT for suggestions) |

---

## 2. Business Objective

Provide sales reps with a real-time AI-powered assistant during Zoom calls that:

1. Listens to the conversation automatically by capturing system audio
2. Transcribes what the prospect says in real time
3. Suggests what the rep should say next — based on company policies, product info, and objection-handling best practices
4. Only suggests when the prospect asks something actionable (questions, objections, buying signals) — not on every sentence

**Business Goals:**
- Reduce rep response time during live calls
- Ensure policy-accurate answers every time
- Improve objection handling and close rates
- Eliminate the need for reps to memorize all company policies
- Zero setup per call — one-click start

---

## 3. Architecture

```
+---------------------------------------------------+
|              Sales Copilot (Electron App)          |
|                                                    |
|  +-------------+    +--------------------------+   |
|  |  Renderer    |    |  Main Process (Node.js)  |   |
|  |  (React UI)  |<-->|                          |   |
|  |              |IPC |  +---------------------+ |   |
|  | - Sidebar    |    |  | Audio Capture Module| |   |
|  | - Suggestions|    |  | (C# WASAPI / Swift) | |   |
|  | - Transcript |    |  +----------+----------+ |   |
|  | - Settings   |    |             | PCM audio   |   |
|  | - Status Bar |    |             v             |   |
|  +-------------+    |  +---------------------+ |   |
|                      |  | OpenAI Whisper API  | |   |
|                      |  | (Transcription)     | |   |
|                      |  +----------+----------+ |   |
|                      |             | transcript  |   |
|                      |             v             |   |
|                      |  +---------------------+ |   |
|                      |  | OpenAI GPT API      | |   |
|                      |  | (AI Suggestions)    | |   |
|                      |  +----------+----------+ |   |
|                      |             | suggestion  |   |
|                      |             v             |   |
|                      |  +---------------------+ |   |
|                      |  | SQLite Database     | |   |
|                      |  | (Local persistence) | |   |
|                      |  +---------------------+ |   |
|                      +--------------------------+   |
+---------------------------------------------------+
```

**Key Architecture Decisions:**
- No separate backend server — everything runs inside one Electron process
- No HTTP/WebSocket between processes — Electron IPC only
- No cloud database — local SQLite file
- No Docker — native desktop app
- API keys encrypted locally with machine-specific key

---

## 4. Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Desktop Shell | Electron 28+ | Cross-platform desktop app |
| Build Tool | electron-vite | Bundles main, preload, renderer |
| Language | TypeScript (strict mode) | All code, zero `any` types |
| UI Framework | React 18 | Renderer process UI |
| Styling | Tailwind CSS | Utility-first CSS |
| State Management | Zustand | Client-side state in renderer |
| Audio Capture (Win) | C# / NAudio (WASAPI loopback) | Captures system audio output |
| Audio Capture (Mac) | Swift / ScreenCaptureKit | Captures Zoom-specific audio |
| Transcription | OpenAI Whisper API (`whisper-1`) | Speech-to-text |
| AI Suggestions | OpenAI GPT API (`gpt-4.1`) | Context-aware sales coaching |
| Database | better-sqlite3 | Local SQLite, no server |
| Settings Storage | electron-store (encrypted) | API keys, company config |
| Logging | electron-log | Structured file logging |
| Validation | Zod | API response validation |
| Package Manager | pnpm | Dependency management |

---

## 5. Data Flow (End to End)

```
1. Rep clicks "Start Listening"
        |
2. Native helper (C# or Swift) captures system/Zoom audio
        | raw PCM 16kHz mono
        v
3. Audio chunks buffered (5 seconds)
        |
        +-- Silence detection (RMS energy check)
        |   +-- Below threshold? --> SKIP (no API call)
        |
        +-- Hallucination filter
        |   +-- "you", "thank you", "bye" only? --> SKIP
        |
        v
4. OpenAI Whisper API (whisper-1)
        | returns transcript text
        v
5. Transcript displayed in UI + saved to SQLite
        |
        +-- Is it just filler/small talk? --> GPT returns skip, NO card shown
        |
        v
6. OpenAI GPT API (gpt-4.1)
        | System prompt includes:
        |   - Company policies (full document embedded)
        |   - Product description
        |   - Common objections
        |   - Rep name
        |
        +-- GPT returns {"skip": true} --> No card shown
        |
        v
7. Suggestion card displayed in UI + saved to SQLite
        |
        |  Card format:
        |  +---------------------------+
        |  | They asked: "..."         |
        |  | Say this: "..."           |
        |  | > Key point 1             |
        |  | > Key point 2             |
        |  | Next: action              |
        |  +---------------------------+
        |
8. Rep clicks "Stop Listening" --> Session saved to DB
```

---

## 6. Functional Modules

### 6.1 Audio Capture
- **Windows:** Spawns `AudioCapture.exe` (C# .NET 8, NAudio WASAPI loopback)
- **macOS:** Spawns `MacAudioCapture` (Swift ScreenCaptureKit)
- **Output:** Raw PCM 16kHz, 16-bit, mono via stdout pipe
- **Reliability:** Auto-restarts on crash with exponential backoff (1s, 2s, 4s — max 3 retries)

### 6.2 Transcription (OpenAI Whisper)
- Buffers 5-second audio chunks before sending
- **Silence detection:** Calculates RMS energy, skips chunks below threshold
- **Hallucination filter:** Rejects known Whisper artifacts ("you", "thank you", single-word noise)
- **Duplicate detection:** Rejects if >80% similar to last transcript
- **Rate:** ~1 API call every 5 seconds during active speech

### 6.3 AI Suggestions (OpenAI GPT)
- **Model:** `gpt-4.1` (fallback chain: `gpt-4.1` --> `gpt-4.1-mini` --> `gpt-4o-mini`)
- **Trigger logic:** Only triggers when prospect says something actionable (question, objection, buying signal)
- **Skip logic:** Returns `{"skip": true}` for filler/small talk — no card shown to rep
- **Rate limited:** Minimum 3 seconds between calls
- **Timeout:** 8 seconds max
- **Knowledge base:** Full Rivulet IQ company policy document embedded in system prompt

### 6.4 Local Database (SQLite)
- **Location (Windows):** `C:\Users\{name}\AppData\Roaming\zoom-copilot\copilot.db`
- **Location (macOS):** `~/Library/Application Support/zoom-copilot/copilot.db`
- **Tables:**

| Table | Key Columns |
|---|---|
| `sessions` | id, started_at, ended_at, duration_seconds, rep_name, suggestion_count, transcript_count |
| `transcripts` | id, session_id, speaker, text, is_final, confidence, created_at |
| `suggestions` | id, session_id, type, urgency, headline, suggestion, bullets (JSON), follow_up, triggered_by, latency_ms, created_at |

- WAL mode enabled for concurrent read/write performance

### 6.5 Settings (Encrypted Store)
- Encrypted with machine-specific key derived from `node-machine-id`
- **Stored fields:**

| Field | Type | Description |
|---|---|---|
| openaiApiKey | string | OpenAI API key (single key for both Whisper and GPT) |
| companyName | string | Company name for AI context |
| productDescription | string | Product/service description |
| repName | string | Sales rep's name |
| topObjections | string | Common objections heard from prospects |
| speakerMap | object | Maps speaker IDs to rep/prospect roles |
| isFirstRun | boolean | Controls first-run setup wizard display |

- API keys never logged (masked to first 8 characters in logs)

### 6.6 UI Components

| Component | Description |
|---|---|
| **FirstRunSetup** | One-time wizard shown on first launch: API key, company info, rep name |
| **Sidebar** | Always-on-top frameless window, 380px wide, pinned to right edge of screen |
| **StatusBar** | Live/Ready status indicator, session timer (MM:SS), Start/Stop button, settings gear icon |
| **SuggestionCard** | "They asked / Say this" format, urgency color-coded (red/amber/indigo), click-to-copy |
| **SuggestionList** | Max 4 visible cards, oldest auto-removed when 5th arrives, cards fade to 50% after 60 seconds |
| **TranscriptFeed** | Rolling transcript feed, max 30 lines, auto-scroll to bottom, speaker-labeled (Rep/Prospect) |
| **SettingsPanel** | Edit all settings, swap speaker map, accessible via gear icon |

---

## 7. Suggestion Types and Urgency Matrix

| Type | Trigger Condition | Typical Urgency | Action for Rep |
|---|---|---|---|
| `question` | Prospect asks a direct question | Medium / High | Answer the question accurately |
| `objection` | Prospect raises concern, pushback, hesitation | High | Provide rebuttal or address concern |
| `buying_signal` | Prospect shows interest, asks about next steps | High | Guide toward closing |
| `general` | Ambiguous but actionable statement | Low | Provide general guidance |
| *(skip — no card)* | Small talk, greetings, filler words | — | No action needed |

---

## 8. Company Policy Knowledge Base

The AI has the full Rivulet IQ Pvt Ltd policy document embedded in its system prompt, covering:

### 8.1 Leave Policy
- Earned Leave: 12 days/year (accrued monthly), +3 quarterly bonus after 1 year of service
- Casual Leave: 6 days/year, max 2 consecutive days
- Sick Leave: 6 days/year, medical certificate required for 3+ days
- Marriage Leave: 6 days (one-time, requires 1 year service + 15 days advance notice)
- Bereavement Leave: 5 days for immediate family
- Maternity Leave: 26 weeks (first two children), 12 weeks (third+)
- Paternity Leave: 5 working days
- Birthday Leave: 1 day (on actual birthday only, no shift for weekends)
- Carry-forward: Maximum 45 days, beyond that forfeited
- Notice period: Only Bereavement, Maternity, and Birthday leave allowed

### 8.2 Work From Home Policy
- 8 WFH days per year, no carry-forward
- 5 working days advance notice required via KEKA portal
- Only 1 person per team on WFH on same day (unless management approves)

### 8.3 Separation and Exit Policy
- Written resignation via email to HR or KEKA portal
- HR acknowledges within 2 working days
- Full and final settlement: next payroll cycle after exit formalities complete
- Relieving letter: only after assets returned + handover complete

### 8.4 Professional Conduct and Discipline
- Attendance: escalating action for repeated lateness (verbal counseling --> written warning --> final warning)
- Deadlines: 4 missed deadlines in a quarter without valid cause triggers PIP
- Appeals: written appeal within 5 working days of any warning

### 8.5 Referral Policy
- HR department employees excluded from referral program
- Referral bonus paid after referred candidate completes 120 days
- Paid via regular payroll cycle

### 8.6 Performance Review
- Conducted annually in April
- Eligibility: must have joined by December 31 of previous year

### 8.7 POSH (Prevention of Sexual Harassment) Policy
- Zero tolerance policy, governed by POSH Act 2013
- Written complaint to Internal Committee within 3 months of incident
- Internal Committee handles all investigations

### 8.8 Contact and Escalation
- HR email: hr@rivuletiq.com
- Escalation path: HR Team --> Director HR/Management --> Managing Director

---

## 9. User Journey

### 9.1 First Launch
1. Rep installs and opens Sales Copilot
2. FirstRunSetup wizard appears
3. Rep enters: OpenAI API key, company name, product description, their name, common objections
4. Clicks "Save and Start"
5. Settings encrypted and stored locally
6. Sidebar view loads — app is ready

### 9.2 Every Subsequent Launch
1. Rep opens Zoom and starts a meeting (normal workflow)
2. Rep opens Sales Copilot (single click)
3. Sidebar appears at right edge of screen, always on top of Zoom
4. Rep clicks "Start Listening"
5. App captures system audio, transcribes prospect speech, shows relevant suggestions
6. Rep uses suggestion cards to respond to prospect in real time
7. Rep clicks "Stop Listening" when call ends
8. Full transcript and all suggestions saved locally
9. No terminal commands, no configuration, no backend needed

### 9.3 Settings Update
1. Rep clicks gear icon in StatusBar
2. Settings panel opens as overlay
3. Rep updates any fields (API key, company info, speaker map)
4. Clicks Save — changes take effect immediately

---

## 10. IPC Communication Channels

### Renderer --> Main Process (Request/Response)

| Channel | Payload | Response | Description |
|---|---|---|---|
| `capture:start` | `{ sessionId: string }` | `void` | Start audio capture + transcription |
| `capture:stop` | none | `void` | Stop capture, save session |
| `settings:get` | none | `Settings` | Retrieve current settings |
| `settings:save` | `Partial<Settings>` | `void` | Save updated settings |
| `session:history` | `{ limit: number }` | `Session[]` | Get past sessions from DB |

### Main Process --> Renderer (Push Events)

| Channel | Payload | Description |
|---|---|---|
| `transcript:new` | `TranscriptLine` | New transcript line (final or interim) |
| `suggestion:new` | `Suggestion` | New AI suggestion card |
| `capture:status` | `CaptureStatus` | Status change (idle/connecting/active/error/stopped) |
| `session:saved` | `{ sessionId: string }` | Session persisted to database |

---

## 11. Error Handling Strategy

| Scenario | Handling |
|---|---|
| Native audio helper crashes | Auto-restart with exponential backoff (1s, 2s, 4s), max 3 retries, then show error status |
| OpenAI Whisper API fails | Log error, skip chunk, continue capturing next chunk |
| OpenAI GPT API fails | Return fallback suggestion or skip, never crash the session |
| GPT model not available | Fallback chain: gpt-4.1 --> gpt-4.1-mini --> gpt-4o-mini |
| Invalid GPT response | Zod validation catches it, returns null (no card shown) |
| Audio silence / noise | RMS energy check + hallucination word filter, skip silently |
| Duplicate transcripts | Similarity check (>80%), skip duplicate |
| Settings corruption | electron-store handles gracefully, reset to defaults if needed |

---

## 12. Non-Functional Requirements

| Requirement | Specification |
|---|---|
| **Latency** | Suggestion appears within 3-5 seconds of prospect finishing a sentence |
| **Privacy** | All data stored locally, no cloud sync, no remote dashboard |
| **Security** | Encrypted API key storage, machine-tied encryption, keys masked in logs |
| **Availability** | Works offline (except API calls), no server dependency |
| **Reliability** | Auto-restart on crashes, graceful degradation, fallback models |
| **Platform** | Windows 10/11 (primary), macOS 13+ (secondary) |
| **Performance** | ~1 Whisper call/5s, ~1 GPT call/5s, <50MB memory baseline |
| **Storage** | SQLite DB grows ~1MB per hour of call time |
| **Logging** | Structured logs via electron-log, stored in OS-standard log directory |

---

## 13. File Structure

```
zoom-copilot/
+-- src/
|   +-- main/                  (Electron main process - Node.js)
|   |   +-- index.ts           (App entry, lifecycle, single-instance lock)
|   |   +-- windows.ts         (BrowserWindow creation, positioning)
|   |   +-- tray.ts            (System tray icon and menu)
|   |   +-- ipc/               (All IPC handlers)
|   |   +-- capture/           (Audio capture - platform routing + native spawn)
|   |   +-- services/          (Whisper, GPT, session orchestrator)
|   |   +-- db/                (SQLite database, migrations, repositories)
|   |   +-- store/             (Encrypted settings store)
|   |   +-- utils/             (Logger, error classes)
|   +-- renderer/              (React UI - Electron renderer process)
|   |   +-- src/
|   |       +-- components/
|   |       |   +-- Sidebar/   (StatusBar, SuggestionCard, TranscriptFeed)
|   |       |   +-- Settings/  (FirstRunSetup, SettingsPanel)
|   |       +-- store/         (Zustand state management)
|   |       +-- hooks/         (useIPC, useSession)
|   +-- preload/               (contextBridge - safe IPC bridge)
+-- native/
|   +-- windows/               (C# WASAPI loopback audio capture)
|   +-- mac/                   (Swift ScreenCaptureKit audio capture)
+-- build/                     (macOS entitlements)
+-- resources/                 (Compiled native helpers)
+-- src/types/index.ts         (All TypeScript interfaces)
```

---

## 14. Out of Scope

The following are explicitly NOT part of this project:

- Multi-user login / authentication
- Cloud sync or remote dashboard
- Web browser version
- CRM integrations (Salesforce, HubSpot, etc.)
- Mobile app (iOS/Android)
- Zoom SDK or Zoom Apps platform integration
- Recall.ai or third-party audio capture services
- Docker containers or cloud deployment
- Multi-language support (English only)
- Video capture or screen recording
- Chat/messaging features

---

## 15. Dev Commands Reference

```bash
pnpm install           # Install all dependencies
pnpm dev               # Run in development mode
pnpm build             # Production build
pnpm build:win         # Windows installer
pnpm build:mac         # macOS DMG
pnpm typecheck         # TypeScript type checking
```

Native helper compilation (one-time):
```bash
# Windows (requires .NET 8 SDK):
cd native/windows && dotnet publish -c Release -r win-x64 --self-contained true
cp bin/Release/net8.0/win-x64/publish/AudioCapture.exe ../../resources/

# macOS (requires Xcode):
cd native/mac && swift build -c release
cp .build/release/MacAudioCapture ../../resources/
```

---

*Document generated: 2026-03-23*
*Project: Sales Copilot v1.0*
*Organization: Rivulet IQ Pvt Ltd (White Label IQ)*
