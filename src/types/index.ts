// ─── Audio ───────────────────────────────────────────────────────

export interface AudioDeviceInfo {
  id: string;
  name: string;
  kind: 'audioinput' | 'audiooutput';
  isDefault: boolean;
}

export interface CaptureConfig {
  /** Device ID for system audio capture (client's voice) */
  systemAudioDeviceId: string;
  /** Sample rate — 16kHz is optimal for Whisper */
  sampleRate: 16000;
}

// ─── Transcript ──────────────────────────────────────────────────

export interface TranscriptEntry {
  id: string;
  /** 'me' = local user, 'other' = any remote participant */
  speaker: 'me' | 'other';
  /** The actual Zoom display name of the speaker (e.g. "Vishal Vasiya") */
  speakerName: string;
  text: string;
  timestamp: number;
  isFinal: boolean;
  confidence: number;
}

// ─── AI Suggestions ──────────────────────────────────────────────

export interface Suggestion {
  id: string;
  text: string;
  isStreaming: boolean;
  triggeredBy: string; // transcript entry ID that caused this
  status: 'active' | 'accepted' | 'dismissed';
  category: SuggestionCategory;
  createdAt: number;
  /** Set to 'web' when answer came from Tavily web search fallback */
  source?: 'pdf' | 'text' | 'web';
  /** Total time in ms from transcript received to suggestion complete */
  generationMs?: number;
}

export type SuggestionCategory =
  | 'question_response'
  | 'objection_handling'
  | 'pricing_inquiry'
  | 'feature_question'
  | 'closing_opportunity'
  | 'general';

// ─── Question Detection ──────────────────────────────────────────

export interface DetectedQuestion {
  transcriptEntryId: string;
  text: string;
  category: SuggestionCategory;
  confidence: number;
}

// ─── PDF Knowledge Base ─────────────────────────────────────────

/** Metadata for a single uploaded knowledge file */
export interface KnowledgeFile {
  /** Unique ID for this file */
  id: string;
  /** Original filename */
  fileName: string;
  /** Number of chunks from this file */
  chunkCount: number;
  /** Upload timestamp */
  uploadedAt: number;
  /** Lifecycle status — undefined or 'ready' means indexed and searchable. */
  status?: 'indexing' | 'ready';
  /** Indexing progress, present only while status === 'indexing'. */
  progress?: { current: number; total: number };
}

export interface PdfKnowledgeStatus {
  /** Whether any files are currently uploaded and indexed */
  isUploaded: boolean;
  /** Original filename of the uploaded PDF (legacy — first file name for backward compat) */
  fileName: string | null;
  /** All uploaded knowledge files */
  files: KnowledgeFile[];
  /** Path to the local FAISS index directory */
  indexPath: string | null;
  /** Total number of chunks indexed across all files */
  chunkCount: number | null;
  /** Upload timestamp (latest) */
  uploadedAt: number | null;
  /** Processing status */
  status: 'none' | 'uploading' | 'processing' | 'ready' | 'error';
  /** Error message if status is 'error' */
  error: string | null;
}

// ─── Settings ────────────────────────────────────────────────────

export interface AppSettings {
  sidebarSide: 'left' | 'right';
  sidebarWidth: number;
  opacity: number;
  /** LLM temperature for AI suggestions, 0.0–1.0. Optimal range: 0.3–0.5. */
  temperature: number;
  autoScroll: boolean;
  questionSensitivity: 'low' | 'medium' | 'high';
  productKnowledge: string; // pasted sales playbook / product info
  openaiApiKey: string | null;
  deepgramApiKey: string | null;
  /** PDF knowledge base metadata */
  pdfKnowledge: PdfKnowledgeStatus | null;
  /** Enable Tavily web search when PDF/text knowledge has no relevant answer */
  webSearchEnabled: boolean;
  /** Tavily API key — stored separately via safeStorage */
  tavilyApiKey: string | null;
  /** Zoom display name override — auto-detected from macOS if not set */
  zoomDisplayName: string | null;
  /**
   * User-defined override for the AI suggestion system prompt.
   * Empty string or null = use the built-in default prompt.
   * Plain text — not encrypted (it's behavior config, not a secret).
   */
  customSystemPrompt: string | null;
}

// ─── Conversation Memory (in-memory only, per-call) ──────────────

/**
 * Live deal card extracted from the in-progress conversation.
 * Used to give the AI cross-utterance context so follow-up questions
 * (e.g. "what about the second one?") resolve correctly.
 *
 * IMPORTANT: This is NOT persisted to disk. It is rebuilt every call.
 */
export interface DealCard {
  company?: string;
  industry?: string;
  decisionMaker?: string;
  budget?: string;
  painPoints: string[];
  /** Services the rep has mentioned/explained — anchor for follow-up Qs */
  discussedServices: string[];
  objectionsRaised: string[];
  interestedIn: string[];
  nextSteps: string[];
  lastUpdatedAt: number;
}

// ─── Meeting Session ─────────────────────────────────────────────

export interface MeetingSummary {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  transcriptEntryCount: number;
  suggestionsGenerated: number;
  suggestionsAccepted: number;
}

// ─── IPC Event Payloads ──────────────────────────────────────────

export interface VolumeLevel {
  client: number; // 0-1 RMS level
}

export interface SuggestionStreamDelta {
  id: string;
  text: string; // incremental chunk
}

// ─── Preload API shape (exposed via contextBridge) ───────────────

export interface MeetingCopilotAPI {
  audio: {
    getDevices: () => Promise<AudioDeviceInfo[]>;
    startCapture: (config: CaptureConfig) => Promise<void>;
    stopCapture: () => Promise<void>;
    onVolumeLevel: (cb: (level: VolumeLevel) => void) => () => void;
  };
  transcript: {
    start: () => Promise<void>;
    stop: () => Promise<void>;
    onUpdate: (cb: (entry: TranscriptEntry) => void) => () => void;
    onInterim: (cb: (entry: TranscriptEntry) => void) => () => void;
    getHistory: () => Promise<TranscriptEntry[]>;
    exportMarkdown: () => Promise<string>;
  };
  suggestions: {
    onNew: (cb: (suggestion: Suggestion) => void) => () => void;
    onStream: (cb: (delta: SuggestionStreamDelta) => void) => () => void;
    dismiss: (id: string) => Promise<void>;
    accept: (id: string) => Promise<void>;
    regenerate: (id: string) => Promise<void>;
  };
  test: {
    /** Dev-only — fire a question through the live AI engine and stream the result back. */
    askQuestion: (payload: {
      transcriptEntryId: string;
      text: string;
      speakerName?: string;
    }) => Promise<void>;
  };
  window: {
    setOpacity: (value: number) => Promise<void>;
    setSide: (side: 'left' | 'right') => Promise<void>;
    setWidth: (px: number) => Promise<void>;
    minimize: () => Promise<void>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    set: (partial: Partial<AppSettings>) => Promise<void>;
    setApiKey: (service: string, key: string) => Promise<void>;
    getApiKey: (service: string) => Promise<string | null>;
    /** Returns the built-in default AI suggestion system prompt (read-only) */
    getDefaultSystemPrompt: () => Promise<string>;
  };
  knowledge: {
    uploadPdf: () => Promise<PdfKnowledgeStatus>;
    getStatus: () => Promise<PdfKnowledgeStatus>;
    remove: (fileId?: string) => Promise<void>;
    /** Per-chunk indexing progress events. Returns an unsubscribe fn. */
    onProgress: (
      cb: (data: { fileId: string; current: number; total: number }) => void
    ) => () => void;
    /** Full status snapshot emitted when a file finishes indexing. */
    onStatusChange: (cb: (status: PdfKnowledgeStatus) => void) => () => void;
  };
  conversation: {
    /** Get the current in-memory deal card */
    getDealCard: () => Promise<DealCard | null>;
    /** Manually reset memory mid-call (rare — used by "New Call" button) */
    reset: () => Promise<void>;
    /** Subscribe to deal card updates */
    onDealCardUpdated: (cb: (card: DealCard) => void) => () => void;
  };
}

declare global {
  interface Window {
    copilot: MeetingCopilotAPI;
  }
}
