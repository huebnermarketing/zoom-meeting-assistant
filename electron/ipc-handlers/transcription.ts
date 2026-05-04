/**
 * Transcription IPC Handlers
 *
 * Two modes:
 *   1. Zoom Captions → Reads Zoom's own live captions (best accuracy, no STT needed)
 *   2. Sarvam AI STT → Captures system audio and transcribes via Sarvam
 *
 * Both modes → GPT-4o suggestions → UI
 */

import { ipcMain, BrowserWindow, app } from 'electron';
import { ZoomCaptionReader } from '../services/zoom-caption-reader';
import { SarvamSTTClient } from '../services/sarvam-stt-client';
import { DeepgramSTTClient } from '../services/deepgram-stt-client';
import { SuggestionEngine } from '../services/suggestion-engine';
import { ConversationMemory } from '../services/conversation-memory';
import { setLocalZoomName } from '../services/zoom-name-detector';
import { getAudioService } from './audio';
import { getApiKey, getSettings, getLocalVectorStore } from './store';
import { trackSuggestion } from './ai-suggestions';
import type { TranscriptEntry, DetectedQuestion, DealCard } from '../../src/types';
import { EventEmitter } from 'events';

let captionReader: ZoomCaptionReader | null = null;
let sttClient: SarvamSTTClient | null = null;
let deepgramClient: DeepgramSTTClient | null = null;
let suggestionEngine: SuggestionEngine | null = null;
let conversationMemory: ConversationMemory | null = null;
let audioDataHandler: ((buffer: Buffer) => void) | null = null;
let transcriptHistory: TranscriptEntry[] = [];
let currentMode: 'zoom-captions' | 'sarvam' | 'deepgram' | null = null;

// Buffer for combining caption chunks before sending to AI
let pendingText: string[] = [];
let flushTimer: NodeJS.Timeout | null = null;
const FLUSH_DELAY_MS = 1500; // Wait 1.5s after last utterance before sending to AI

// Deduplication: track recently sent texts to prevent duplicate AI calls
// Zoom's caption table re-emits old entries when it scrolls/rebuilds
const recentlySentTexts: string[] = [];
const MAX_RECENT_TEXTS = 30; // Keep last 30 sent texts for comparison

// ── ENTRY-LEVEL DEDUP ────────────────────────────────────────────
// Zoom's caption table SCROLLS, which causes the native binary to re-emit
// old caption rows as if they were new. Without this guard, the same
// utterance gets added to memory/transcript multiple times, polluting the
// rolling summary and deal card.
//
// We track the last N entries by speaker+normalizedText. If a new entry
// matches (exact or substring overlap), we skip it entirely BEFORE memory
// and transcript get touched.
const recentlyProcessedEntries: Array<{
  speaker: 'me' | 'other';
  normalizedText: string;
  timestamp: number;
}> = [];
const MAX_RECENT_ENTRIES = 40;
const ENTRY_DEDUP_WINDOW_MS = 60_000; // 60s — anything older is "new" again

function isDuplicateEntry(speaker: 'me' | 'other', text: string): boolean {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
  const now = Date.now();

  // Prune entries older than the dedup window
  while (
    recentlyProcessedEntries.length > 0 &&
    now - recentlyProcessedEntries[0].timestamp > ENTRY_DEDUP_WINDOW_MS
  ) {
    recentlyProcessedEntries.shift();
  }

  for (const prev of recentlyProcessedEntries) {
    // Speaker must match for substring dedup — different speakers saying
    // similar things is real conversation, not a re-emit.
    if (prev.speaker !== speaker) continue;
    if (prev.normalizedText === normalized) return true;
    // Substring overlap: catches re-emits where Zoom extended the row
    // (e.g. "We have an idea" → "We have an idea for a platform")
    if (normalized.length > 20) {
      if (prev.normalizedText.includes(normalized) || normalized.includes(prev.normalizedText)) {
        return true;
      }
    }
  }

  // Not a duplicate — record it
  recentlyProcessedEntries.push({ speaker, normalizedText: normalized, timestamp: now });
  if (recentlyProcessedEntries.length > MAX_RECENT_ENTRIES) {
    recentlyProcessedEntries.shift();
  }
  return false;
}

export function registerTranscriptionHandlers(mainWindow: BrowserWindow): void {

  // Filter out Zoom UI text that leaks through as captions
  const ZOOM_UI_PATTERNS = [
    /haven't connected your calendar/i,
    /connect now/i,
    /manage all your meetings and events/i,
    /uh-oh\./i,
    /sign up for free/i,
    /upgrade your account/i,
    /^today,\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
    /AI Companion/i,
    /suggested prompts/i,
    /AI can make mistakes/i,
    /try on the web/i,
    /^BASIC$/i,
    /^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*(AM|PM)?$/i,
  ];

  function isZoomUIText(text: string): boolean {
    return ZOOM_UI_PATTERNS.some((p) => p.test(text));
  }

  // ── Sentence-completeness check ──────────────────────────────────
  // Zoom captions often produce garbled partial text. Only send to AI
  // if the text looks like a real, complete thought worth responding to.
  const MIN_AI_WORDS = 4;

  function looksComplete(text: string): boolean {
    const words = text.split(/\s+/).filter(Boolean);

    // Too short to be a real question or statement
    if (words.length < MIN_AI_WORDS) return false;

    // Check if it contains real English (filters pure garble like "Eigmentoprocessor")
    const commonWords = /\b(what|how|can|do|does|is|are|will|would|could|should|we|you|your|our|the|and|or|for|in|on|to|of|a|an|it|that|this|my|i|have|has|get|need|want|like|about|from|with|not|but|if|at|by)\b/i;
    if (!commonWords.test(text)) return false;

    // Path A: ends with terminal punctuation → looks complete
    const endsWithPunctuation = /[.?!][\s"']*$/.test(text.trim());
    if (endsWithPunctuation) return true;

    // Path B: 6+ words AND contains a question/statement opener → accept even without punctuation
    // (Zoom captions often skip terminal punctuation, especially for unfinished thoughts the
    // client paused mid-way. We don't want to lose those — they're real questions.)
    if (words.length >= 6) {
      const hasQuestionOpener = /\b(what|how|why|when|where|which|who|can|could|would|should|is|are|do|does|did|will|tell|explain|let|need|want)\b/i.test(text);
      const hasYouReference = /\byou(r|rs)?\b/i.test(text);
      if (hasQuestionOpener || hasYouReference) return true;
    }

    return false;
  }

  // Shared: wire transcript to UI + AI
  function onTranscript(entry: TranscriptEntry) {
    // ── Detailed transcript arrival log ──
    const speakerLabel = entry.speaker === 'me' ? 'YOU' : entry.speakerName || 'Client';
    const wordCount = entry.text.split(/\s+/).filter(Boolean).length;
    console.log(`[Transcription] 📥 ${speakerLabel} (${entry.speaker}): "${entry.text}" (${wordCount}w/${entry.text.length}c, conf=${entry.confidence})`);

    // Skip Zoom UI promotional text that leaks through as captions
    if (isZoomUIText(entry.text)) {
      console.log(`[Transcription] 🗑  Filtered Zoom UI text: "${entry.text}"`);
      return;
    }

    // ── Entry-level dedup: skip Zoom scroll re-emits BEFORE polluting memory ──
    // Without this, the same caption gets added to transcript history, conversation
    // memory, and the AI pipeline multiple times when Zoom's caption table scrolls.
    if (isDuplicateEntry(entry.speaker, entry.text)) {
      console.log(`[Transcription] 🔁 Skipping re-emitted entry (Zoom scroll dedup): "${entry.text.substring(0, 80)}..."`);
      return;
    }

    transcriptHistory.push(entry);

    // Feed BOTH rep and client utterances to memory — the rep's explanations
    // ARE what gets remembered ("services already discussed"), and the client's
    // questions update the deal card. Memory needs the full conversation.
    if (conversationMemory) {
      conversationMemory.addUtterance(entry.speaker, entry.text);
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('transcript:update', entry);
    }

    // ── CRITICAL: Only generate AI suggestions for participant (client) speech ──
    // The sales rep (speaker === 'me') does NOT need suggestions for their own words.
    // We still add to transcriptHistory above so the AI has full conversation context,
    // but we skip the AI suggestion pipeline entirely for the rep's own speech.

    // Method 1: Trust the speaker tag from ZoomCaptionReader (when native detection works)
    if (entry.speaker === 'me') {
      console.log(`[Transcription] ⏭ Skipping AI — own speech (speaker tag): "${entry.text.substring(0, 80)}..."`);
      return;
    }

    // Method 2: Content-based fallback — ONLY runs when Zoom did NOT identify the speaker.
    // When Zoom positively identifies a non-rep speaker (entry.speakerName is set), we trust
    // the speaker tag — clients often say "we" too ("We are planning to improve our website...").
    // The heuristic is just a safety net for the case where speakerName is empty/unknown.
    if (!entry.speakerName || entry.speakerName.trim().length === 0) {
      // Strategy: If text starts with or heavily uses "we/our" as the SUBJECT (the speaker
      // is describing what THEIR company does), it's likely the sales rep talking.

      // Check 1: Text starts with a rep-style opening (most reliable signal)
      const startsLikeRep = /^\s*(we\b|our\b|actually,?\s*(we|our)|so,?\s*(we|our|to clarify|when it comes)|uh,?\s*(we|our|actually|no)|yeah,?\s*(we|so|absolutely)|it('s| is) (a |really )|the (process|timeline|pricing|package|service)|wireframe|shopify lite is)/i.test(entry.text);

      // Check 2: Contains strong rep phrases anywhere in the text
      const hasRepPhrases = /\b(we offer|we provide|we have (a |got|worked|actually|found|shifted|some)|our (service|package|team|solution|focus|shopify|webflow|wordpress|product|pricing|social media|website|brand|comprehensive|custom|process|account|Woo)|we can (definitely|provide|get|help)|we don't offer|we don't |we typically|we specialize|we actually|we also|we do include|we follow|we focus|we prioritize|we recommend|we have found|we have worked|we will define|we use |i('d| would| will) be happy to|i('d| would) like to clarify|let me (explain|get back|walk you)|to clarify when|included in (our|the pack)|starts (from|with)|it includes|not included in the|scope them out|depending on the (complexity|scope|level))\b/i.test(entry.text);

      // Check 3: High density of "we/our" — 3+ times suggests the rep describing their company
      const weOurCount = (entry.text.match(/\b(we|our)\b/gi) || []).length;
      const isWeHeavy = weOurCount >= 3;

      if (startsLikeRep || hasRepPhrases || isWeHeavy) {
        const reason = startsLikeRep ? 'starts-like-rep' : hasRepPhrases ? 'rep-phrases' : 'we/our-heavy';
        console.log(`[Transcription] ⏭ Skipping AI — detected own speech (${reason}, no speakerName): "${entry.text.substring(0, 80)}..."`);
        return;
      }
    }

    // Queue each clean utterance. ZoomCaptionReader now emits only delta text
    // (new words since last utterance), so no deduplication needed here.
    pendingText.push(entry.text);

    // Track when the first caption in this batch arrived
    if (pendingText.length === 1) {
      (globalThis as any).__captionBatchStart = Date.now();
    }

    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const allText = pendingText.slice();
      pendingText = [];

      const fullText = allText.join(' ').trim();
      if (!fullText || !suggestionEngine) return;

      // Skip garbled or incomplete captions — don't waste an AI call
      if (!looksComplete(fullText)) {
        console.log(`[Transcription] Skipping incomplete/garbled: "${fullText}"`);
        return;
      }

      // Deduplication: skip if we already sent this exact text (or very similar) recently
      // Zoom's caption table re-emits old entries when it scrolls/rebuilds
      const normalizedText = fullText.toLowerCase().replace(/\s+/g, ' ').trim();
      const isDuplicate = recentlySentTexts.some(prev => {
        // Exact match
        if (prev === normalizedText) return true;
        // One contains the other (handles slightly truncated/extended versions)
        if (normalizedText.length > 20 && (prev.includes(normalizedText) || normalizedText.includes(prev))) return true;
        return false;
      });

      if (isDuplicate) {
        console.log(`[Transcription] ⏭ Skipping duplicate: "${fullText.substring(0, 60)}..."`);
        return;
      }

      // Track this text for future dedup
      recentlySentTexts.push(normalizedText);
      if (recentlySentTexts.length > MAX_RECENT_TEXTS) {
        recentlySentTexts.shift(); // Remove oldest
      }

      const captionArrivalMs = (globalThis as any).__captionBatchStart || Date.now();
      const silenceBufferMs = Date.now() - captionArrivalMs;
      const pipelineStart = Date.now();

      console.log(`[Transcription] Sending to AI: "${fullText}"`);
      console.log(`[Pipeline] ⏱ Step 1 (Caption → Buffer): ${(silenceBufferMs / 1000).toFixed(2)}s (includes ${FLUSH_DELAY_MS / 1000}s silence wait)`);

      const question: DetectedQuestion = {
        transcriptEntryId: entry.id,
        text: fullText,
        category: 'general',
        confidence: 1.0,
      };

      suggestionEngine.generate(question, transcriptHistory, {
        onStream: (delta) => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('suggestion:stream', delta);
        },
        onComplete: (suggestion) => {
          const totalMs = Date.now() - captionArrivalMs;
          const aiMs = Date.now() - pipelineStart;
          console.log(`[Pipeline] ⏱ End-to-end: Caption→Suggestion = ${(totalMs / 1000).toFixed(2)}s (buffer=${(silenceBufferMs / 1000).toFixed(2)}s + AI=${(aiMs / 1000).toFixed(2)}s)`);
          trackSuggestion({ id: suggestion.id, triggeredBy: suggestion.triggeredBy, text: suggestion.text, status: 'active' });
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('suggestion:new', suggestion);
        },
        onError: (err) => console.error('[AI] Error:', err.message),
      });
    }, FLUSH_DELAY_MS);
  }

  ipcMain.handle('transcription:start', async () => {
    const openaiKey = getApiKey('openai') || 'sk-placeholder-no-openai-key';

    // OpenAI key is required
    if (openaiKey === 'sk-placeholder-no-openai-key') {
      throw new Error('No API key set. Add an OpenAI key in Settings.');
    }

    const settings = getSettings();
    transcriptHistory = [];
    pendingText = [];

    // Reset dedup history at the start of a new call so the same questions
    // from a previous session don't get suppressed.
    recentlySentTexts.length = 0;

    // ── Conversation Memory: in-memory only, wiped at call end / app quit ──
    // Tracks deal card (services discussed, pain points, etc.) + rolling summary
    // so follow-up questions like "tell me more about the second one" resolve.
    conversationMemory = new ConversationMemory(getApiKey('openai'));
    conversationMemory.on('deal-card-updated', (card: DealCard) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('conversation:deal-card-updated', card);
      }
    });

    // OpenAI (gpt-5.4-mini primary, gpt-5.4-nano hedge) for suggestions
    suggestionEngine = new SuggestionEngine(openaiKey);
    suggestionEngine.setConversationMemory(conversationMemory);

    // Apply user-customized system prompt (falls back to default if null/empty)
    if (settings.customSystemPrompt) {
      suggestionEngine.setSystemPrompt(settings.customSystemPrompt);
    }

    // Wire knowledge source: Local FAISS index takes priority over text
    // Await ensures the FAISS restore from disk is complete before checking
    const localStore = await getLocalVectorStore();
    if (localStore) {
      suggestionEngine.setLocalIndex(localStore);
      console.log(`[Transcription] Using PDF knowledge (local FAISS: ${localStore.getChunkCount()} chunks)`);
    } else if (settings.productKnowledge) {
      suggestionEngine.setProductKnowledge(settings.productKnowledge);
      console.log('[Transcription] Using text knowledge');
    } else {
      console.log('[Transcription] No product knowledge — general responses only');
    }

    // Wire web search fallback (Tavily)
    const tavilyKey = getApiKey('tavily');
    suggestionEngine.setWebSearch({
      enabled: settings.webSearchEnabled ?? false,
      tavilyApiKey: tavilyKey,
    });
    if (settings.webSearchEnabled && tavilyKey) {
      console.log('[Transcription] Web search fallback: enabled (Tavily)');
    } else if (settings.webSearchEnabled && !tavilyKey) {
      console.warn('[Transcription] Web search enabled but no Tavily API key set');
    }

    // Check which audio device was selected
    const audioService = getAudioService();
    const isZoomCaptions = audioService === null; // zoom-captions mode doesn't use audio

    // Determine mode from the device that was started
    // The ControlBar starts audio capture before transcription:start
    // If deviceId was 'zoom-captions', audio service won't be running

    // Try Zoom Captions first (if no audio service = zoom-captions was selected)
    if (!audioService) {
      // Zoom Captions mode
      currentMode = 'zoom-captions';
      console.log('[Transcription] Mode: Zoom Captions (reading from Zoom window)');

      // Set local user's Zoom display name from Settings for Me vs Other labeling
      setLocalZoomName(settings.zoomDisplayName);


      captionReader = new ZoomCaptionReader();
      captionReader.on('transcript', onTranscript);
      captionReader.on('error', (err: Error) => console.error('[ZoomCaptions]', err.message));
      await captionReader.start();

      console.log('[Transcription] Running — Zoom Captions → AI pipeline active (OpenAI gpt-5.4-mini/nano hedged)');
      return;
    }

    // Try Deepgram first (has speaker diarization), fall back to Sarvam
    const deepgramKey = getApiKey('deepgram');
    const sarvamKey = getApiKey('sarvam');

    if (deepgramKey) {
      // Deepgram STT mode (with speaker diarization)
      currentMode = 'deepgram';
      console.log('[Transcription] Mode: Deepgram STT (with speaker diarization)');

      deepgramClient = new DeepgramSTTClient({
        apiKey: deepgramKey,
        language: 'en',
        model: 'nova-3',
        localUserName: settings.zoomDisplayName,
      });

      // Track audio flow for debugging
      let audioChunkCount = 0;
      let totalBytes = 0;
      audioDataHandler = (buf: Buffer) => {
        audioChunkCount++;
        totalBytes += buf.length;
        // Log every 100 chunks (~every 3-5 seconds)
        if (audioChunkCount % 100 === 1) {
          console.log(`[DeepgramAudio] Chunk #${audioChunkCount}: ${buf.length} bytes (total: ${(totalBytes / 1024).toFixed(0)}KB)`);
        }
        deepgramClient?.feedAudio(buf);
      };
      audioService.on('data', audioDataHandler);

      deepgramClient.on('interim', (entry: TranscriptEntry) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcript:interim', entry);
        }
      });

      deepgramClient.on('transcript', onTranscript);
      deepgramClient.on('error', (err: Error) => console.error('[DeepgramSTT]', err.message));

      await deepgramClient.start();
      console.log('[Transcription] Running — Deepgram (diarize) → AI pipeline active');

    } else if (sarvamKey) {
      // Sarvam AI STT mode (no speaker diarization)
      currentMode = 'sarvam';
      console.log('[Transcription] Mode: Sarvam AI STT (no speaker diarization)');

      sttClient = new SarvamSTTClient({
        apiKey: sarvamKey,
        language: 'en-IN',
        model: 'saaras:v3',
        mode: 'transcribe',
      });

      audioDataHandler = (buf: Buffer) => sttClient?.feedAudio(buf);
      audioService.on('data', audioDataHandler);

      sttClient.on('interim', (entry: TranscriptEntry) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcript:interim', entry);
        }
      });

      sttClient.on('transcript', onTranscript);
      sttClient.on('error', (err: Error) => console.error('[STT]', err.message));

      await sttClient.start();
      console.log('[Transcription] Running — Sarvam AI → AI pipeline active');

    } else {
      throw new Error('No STT API key set. Add a Deepgram or Sarvam key in Settings.');
    }
  });

  ipcMain.handle('transcription:stop', async () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }

    // Flush any pending text to AI
    if (pendingText.length > 0 && suggestionEngine) {
      const fullText = pendingText.join(' ').trim();
      pendingText = [];
      if (fullText) {
        console.log(`[Transcription] Final flush to AI: "${fullText}"`);
      }
    }

    if (captionReader) {
      await captionReader.stop().catch(() => {});
      captionReader.removeAllListeners();
      captionReader = null;
    }

    if (audioDataHandler) {
      getAudioService()?.removeListener('data', audioDataHandler);
      audioDataHandler = null;
    }

    if (deepgramClient) {
      await deepgramClient.stop().catch(() => {});
      deepgramClient.removeAllListeners();
      deepgramClient = null;
    }

    if (sttClient) {
      await sttClient.stop().catch(() => {});
      sttClient.removeAllListeners();
      sttClient = null;
    }

    if (suggestionEngine) {
      await suggestionEngine.destroy().catch(() => {});
      suggestionEngine = null;
    }

    // Wipe in-memory conversation memory — call has ended, no PII left behind
    if (conversationMemory) {
      conversationMemory.removeAllListeners();
      conversationMemory.reset();
      conversationMemory = null;
    }

    // Notify renderer to clear the deal card UI
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('conversation:deal-card-updated', null);
    }

    currentMode = null;
    console.log('[Transcription] Stopped — conversation memory wiped');
  });

  // ── Conversation memory IPC ─────────────────────────────────
  ipcMain.handle('conversation:get-deal-card', () => {
    return conversationMemory?.getDealCard() ?? null;
  });

  ipcMain.handle('conversation:reset', () => {
    conversationMemory?.reset();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('conversation:deal-card-updated', null);
    }
  });

  ipcMain.handle('transcript:get-history', () => transcriptHistory);

  ipcMain.handle('transcript:export-markdown', () => {
    if (!transcriptHistory.length) return '# Meeting Transcript\n\nNo transcript.';
    const lines = transcriptHistory.map((e) => {
      const t = new Date(e.timestamp).toLocaleTimeString();
      const label = e.speaker === 'me'
        ? `**${e.speakerName || 'Me'}** (You)`
        : `**${e.speakerName || 'Participant'}**`;
      return `${label} (${t}):\n${e.text}\n`;
    });
    return `# Meeting Transcript\n\n---\n\n` + lines.join('\n');
  });

  // ── Stress test entry point (DEV ONLY) ──────────────────────
  // Bypasses the audio + STT path. Takes a question text + a
  // synthetic transcript entry ID, runs it through the live AI
  // engine, and emits suggestion:stream / suggestion:new events
  // back via the same IPC channels real captions use. The renderer
  // hooks pick them up unchanged.
  //
  // Stripped from production builds — the renderer never invokes
  // it (DemoMode + StressTest components are guarded by
  // import.meta.env.DEV) but we also gate the handler itself so
  // the IPC surface area is smaller in packaged builds.
  if (!app.isPackaged) {
  ipcMain.handle(
    'engine:test-question',
    async (_event, payload: { transcriptEntryId: string; text: string; speakerName?: string }) => {
      if (!suggestionEngine) {
        // Lazy init so the rep doesn't have to "Start Listening" first
        const openaiKey = getApiKey('openai');
        if (!openaiKey || openaiKey === 'sk-placeholder-no-openai-key') {
          throw new Error('No OpenAI key set. Add one in Settings before running the stress test.');
        }
        suggestionEngine = new SuggestionEngine(openaiKey);
        const settings = getSettings();
        if (settings.customSystemPrompt) {
          suggestionEngine.setSystemPrompt(settings.customSystemPrompt);
        }
        const localStore = await getLocalVectorStore();
        if (localStore?.isReady()) {
          suggestionEngine.setLocalIndex(localStore);
        }
      }

      // Build a synthetic transcript entry and append to history so
      // the engine has context if other test questions came before.
      const entry: TranscriptEntry = {
        id: payload.transcriptEntryId,
        speaker: 'other',
        speakerName: payload.speakerName ?? 'Test Client',
        text: payload.text,
        timestamp: Date.now(),
        isFinal: true,
        confidence: 1.0,
      };
      transcriptHistory.push(entry);

      const question: DetectedQuestion = {
        transcriptEntryId: entry.id,
        text: payload.text,
        category: 'general',
        confidence: 1.0,
      };

      const startMs = Date.now();
      console.log(`[StressTest] ▶ "${payload.text.substring(0, 80)}..."`);

      return new Promise<void>((resolve, reject) => {
        suggestionEngine!.generate(question, transcriptHistory, {
          onStream: (delta) => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('suggestion:stream', delta);
            }
          },
          onComplete: (suggestion) => {
            const elapsed = Date.now() - startMs;
            console.log(`[StressTest] ✓ ${(elapsed / 1000).toFixed(2)}s — "${suggestion.text.substring(0, 80)}..."`);
            trackSuggestion({
              id: suggestion.id,
              triggeredBy: suggestion.triggeredBy,
              text: suggestion.text,
              status: 'active',
            });
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('suggestion:new', suggestion);
            }
            resolve();
          },
          onError: (err) => {
            console.error('[StressTest] ✗', err.message);
            reject(err);
          },
        });
      });
    }
  );
  } // end DEV-only stress test handler
}

export function getTranscriptHistory(): TranscriptEntry[] {
  return transcriptHistory;
}

/** Wipe in-memory conversation memory (called on app quit). */
export function wipeConversationMemory(): void {
  if (conversationMemory) {
    conversationMemory.removeAllListeners();
    conversationMemory.reset();
    conversationMemory = null;
  }
}

/** Push an updated custom system prompt to the live SuggestionEngine.
 *  Returns true if applied (engine running), false if no active engine. */
export function applyCustomSystemPromptToLiveEngine(prompt: string | null): boolean {
  if (!suggestionEngine) return false;
  suggestionEngine.setSystemPrompt(prompt);
  return true;
}
