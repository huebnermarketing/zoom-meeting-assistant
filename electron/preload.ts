import { contextBridge, ipcRenderer } from 'electron';
import type {
  MeetingCopilotAPI,
  TranscriptEntry,
  Suggestion,
  SuggestionStreamDelta,
  VolumeLevel,
  CaptureConfig,
  AudioDeviceInfo,
  AppSettings,
  PdfKnowledgeStatus,
  DealCard,
} from '../src/types';

/**
 * Helper: subscribe to an IPC channel, return an unsubscribe function.
 * Follows electron-base pattern of never exposing ipcRenderer directly.
 */
function onChannel<T>(channel: string, callback: (data: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, data: T) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

// ─── API exposed to renderer via window.copilot ──────────────────

const api: MeetingCopilotAPI = {
  // ── Audio ────────────────────────────────────────────────────
  audio: {
    getDevices: (): Promise<AudioDeviceInfo[]> =>
      ipcRenderer.invoke('audio:get-devices'),

    startCapture: (config: CaptureConfig): Promise<void> =>
      ipcRenderer.invoke('audio:start-capture', config),

    stopCapture: (): Promise<void> =>
      ipcRenderer.invoke('audio:stop-capture'),

    onVolumeLevel: (cb: (level: VolumeLevel) => void): (() => void) =>
      onChannel('audio:volume-level', cb),
  },

  // ── Transcript ───────────────────────────────────────────────
  transcript: {
    start: (): Promise<void> =>
      ipcRenderer.invoke('transcription:start'),

    stop: (): Promise<void> =>
      ipcRenderer.invoke('transcription:stop'),

    onUpdate: (cb: (entry: TranscriptEntry) => void): (() => void) =>
      onChannel('transcript:update', cb),

    onInterim: (cb: (entry: TranscriptEntry) => void): (() => void) =>
      onChannel('transcript:interim', cb),

    getHistory: (): Promise<TranscriptEntry[]> =>
      ipcRenderer.invoke('transcript:get-history'),

    exportMarkdown: (): Promise<string> =>
      ipcRenderer.invoke('transcript:export-markdown'),
  },

  // ── AI Suggestions ───────────────────────────────────────────
  suggestions: {
    onNew: (cb: (suggestion: Suggestion) => void): (() => void) =>
      onChannel('suggestion:new', cb),

    onStream: (cb: (delta: SuggestionStreamDelta) => void): (() => void) =>
      onChannel('suggestion:stream', cb),

    dismiss: (id: string): Promise<void> =>
      ipcRenderer.invoke('suggestion:dismiss', id),

    accept: (id: string): Promise<void> =>
      ipcRenderer.invoke('suggestion:accept', id),

    regenerate: (id: string): Promise<void> =>
      ipcRenderer.invoke('suggestion:regenerate', id),
  },

  // ── Test / Stress Test (dev only) ────────────────────────────
  test: {
    askQuestion: (payload: {
      transcriptEntryId: string;
      text: string;
      speakerName?: string;
    }): Promise<void> => ipcRenderer.invoke('engine:test-question', payload),
  },

  // ── Window Control ───────────────────────────────────────────
  window: {
    setOpacity: (value: number): Promise<void> =>
      ipcRenderer.invoke('window:set-opacity', value),

    setSide: (side: 'left' | 'right'): Promise<void> =>
      ipcRenderer.invoke('window:set-side', side),

    setWidth: (px: number): Promise<void> =>
      ipcRenderer.invoke('window:set-width', px),

    minimize: (): Promise<void> =>
      ipcRenderer.invoke('window:minimize'),
  },

  // ── Settings ─────────────────────────────────────────────────
  settings: {
    get: (): Promise<AppSettings> =>
      ipcRenderer.invoke('settings:get'),

    set: (partial: Partial<AppSettings>): Promise<void> =>
      ipcRenderer.invoke('settings:set', partial),

    setApiKey: (service: string, key: string): Promise<void> =>
      ipcRenderer.invoke('settings:set-api-key', service, key),

    getApiKey: (service: string): Promise<string | null> =>
      ipcRenderer.invoke('settings:get-api-key', service),

    getDefaultSystemPrompt: (): Promise<string> =>
      ipcRenderer.invoke('settings:get-default-system-prompt'),
  },

  // ── PDF Knowledge Base ──────────────────────────────────────
  knowledge: {
    uploadPdf: (): Promise<PdfKnowledgeStatus> =>
      ipcRenderer.invoke('knowledge:upload-pdf'),

    getStatus: (): Promise<PdfKnowledgeStatus> =>
      ipcRenderer.invoke('knowledge:get-status'),

    remove: (fileId?: string): Promise<void> =>
      ipcRenderer.invoke('knowledge:remove', fileId),

    /** Subscribe to per-chunk indexing progress for a specific file. */
    onProgress: (
      cb: (data: { fileId: string; current: number; total: number }) => void
    ): (() => void) => onChannel('knowledge:progress', cb),

    /** Subscribe to full status snapshots emitted when a file flips ready/removed. */
    onStatusChange: (cb: (status: PdfKnowledgeStatus) => void): (() => void) =>
      onChannel('knowledge:status-changed', cb),
  },

  // ── Conversation Memory (in-memory deal card) ───────────────
  conversation: {
    getDealCard: (): Promise<DealCard | null> =>
      ipcRenderer.invoke('conversation:get-deal-card'),

    reset: (): Promise<void> =>
      ipcRenderer.invoke('conversation:reset'),

    onDealCardUpdated: (cb: (card: DealCard) => void): (() => void) =>
      onChannel('conversation:deal-card-updated', cb),
  },
};

contextBridge.exposeInMainWorld('copilot', api);
