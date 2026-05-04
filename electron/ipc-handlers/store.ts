/**
 * Store IPC Handlers — persistent settings via electron-store
 *
 * Follows electron-base pattern:
 *   - Machine-derived encryption key (not hardcoded)
 *   - API keys stored via Electron's safeStorage (OS keychain)
 *   - Type-safe schema with defaults
 */

import { ipcMain, safeStorage, dialog, BrowserWindow } from 'electron';
import Store from 'electron-store';
import machineId from 'node-machine-id';
const { machineIdSync } = machineId;
import type { AppSettings, MeetingSummary } from '../../src/types';
import { PdfKnowledgeService } from '../services/pdf-knowledge';
import { LocalVectorStore } from '../services/local-vector-store';
import { DEFAULT_SYSTEM_PROMPT, setSuggestionTemperature } from '../services/suggestion-engine';
import { applyCustomSystemPromptToLiveEngine } from './transcription';

// ─── Store Schema ────────────────────────────────────────────────

interface StoreSchema {
  settings: AppSettings;
  meetingHistory: MeetingSummary[];
  // API keys stored as encrypted base64 strings
  encryptedKeys: Record<string, string>;
}

const store = new Store<StoreSchema>({
  name: 'meeting-copilot-data',
  encryptionKey: machineIdSync().slice(0, 32), // Machine-derived — not hardcoded
  defaults: {
    settings: {
      sidebarSide: 'right',
      sidebarWidth: 400,
      opacity: 1.0,
      temperature: 0.3,
      autoScroll: true,
      questionSensitivity: 'medium',
      productKnowledge: '',
      openaiApiKey: null, // Stored separately via safeStorage
      deepgramApiKey: null, // Stored separately via safeStorage
      pdfKnowledge: null,
      webSearchEnabled: false,
      tavilyApiKey: null, // Stored separately via safeStorage
      zoomDisplayName: null, // Auto-detected from macOS if not set
      customSystemPrompt: null, // Falls back to DEFAULT_SYSTEM_PROMPT when null/empty
    },
    meetingHistory: [],
    encryptedKeys: {},
  },
});

// ─── API Key Management (OS keychain via safeStorage) ────────────

export function storeApiKey(service: string, key: string): void {
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(key);
    store.set(`encryptedKeys.${service}`, encrypted.toString('base64'));
  } else {
    // Fallback: store in encrypted electron-store (less secure but functional)
    console.warn('[Store] safeStorage not available — using fallback encryption');
    store.set(`encryptedKeys.${service}`, Buffer.from(key).toString('base64'));
  }
}

export function getApiKey(service: string): string | null {
  const encrypted = store.get(`encryptedKeys.${service}`) as string | undefined;
  if (!encrypted) return null;

  try {
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
    } else {
      return Buffer.from(encrypted, 'base64').toString('utf-8');
    }
  } catch (err) {
    console.error(`[Store] Failed to decrypt API key for ${service}:`, err);
    return null;
  }
}

// ─── Settings Access (exported for use in main.ts + other handlers) ─

export function getSettings(): AppSettings {
  return store.get('settings');
}

export function updateSettings(partial: Partial<AppSettings>): void {
  const current = store.get('settings');
  store.set('settings', { ...current, ...partial });
}

// ─── Meeting History ─────────────────────────────────────────────

export function saveMeetingSummary(summary: MeetingSummary): void {
  const history = store.get('meetingHistory');
  history.push(summary);
  // Keep last 100 meetings
  if (history.length > 100) {
    history.splice(0, history.length - 100);
  }
  store.set('meetingHistory', history);
}

// ─── PDF Knowledge Base (Local FAISS) ───────────────────────────

let localVectorStore: LocalVectorStore | null = null;
let pdfService: PdfKnowledgeService | null = null;

function getLocalStore(): LocalVectorStore {
  if (!localVectorStore) {
    localVectorStore = new LocalVectorStore();
  }
  return localVectorStore;
}

let pdfRestorePromise: Promise<void> | null = null;

function getPdfService(): PdfKnowledgeService {
  if (!pdfService) {
    const store = getLocalStore();
    pdfService = new PdfKnowledgeService(store);

    // Restore previous state from settings (loads FAISS index from disk)
    const settings = getSettings();
    if (settings.pdfKnowledge) {
      // Store the promise so we can await it before using the local store
      pdfRestorePromise = pdfService.restoreFromSettings(settings.pdfKnowledge);
    }
  }
  return pdfService;
}

/** Exported so transcription handler can get the local vector store.
 *  Awaits the FAISS restore if it's still in progress. */
export async function getLocalVectorStore(): Promise<LocalVectorStore | null> {
  const service = getPdfService();
  // Wait for restore to complete before checking readiness
  if (pdfRestorePromise) {
    await pdfRestorePromise;
    pdfRestorePromise = null;
  }
  return service.isReady() ? service.getLocalStore() : null;
}

// ─── IPC Registration ────────────────────────────────────────────

export function registerStoreHandlers(mainWindow?: BrowserWindow): void {

  ipcMain.handle('settings:get', () => {
    return getSettings();
  });

  ipcMain.handle('settings:set', (_event, partial: Partial<AppSettings>) => {
    updateSettings(partial);
    // If the system prompt changed, push it live to the running engine (if any)
    // so the change applies to the very next AI suggestion mid-call.
    if ('customSystemPrompt' in partial) {
      applyCustomSystemPromptToLiveEngine(partial.customSystemPrompt ?? null);
    }
    // Push live temperature to the engine so the next suggestion uses it.
    if ('temperature' in partial && typeof partial.temperature === 'number') {
      setSuggestionTemperature(partial.temperature);
    }
  });

  ipcMain.handle('settings:set-api-key', (_event, service: string, key: string) => {
    storeApiKey(service, key);
    // Reset PDF service when OpenAI key changes so it picks up the new key
    if (service === 'openai') pdfService = null;
  });

  /** Return the saved API key for a service (full value for display in settings) */
  ipcMain.handle('settings:get-api-key', (_event, service: string): string | null => {
    return getApiKey(service);
  });

  /** Expose the read-only default system prompt so the Settings UI can show
   *  a "Reset to default" button without duplicating the prompt text. */
  ipcMain.handle('settings:get-default-system-prompt', (): string => {
    return DEFAULT_SYSTEM_PROMPT;
  });

  // ── PDF Knowledge Handlers ──────────────────────────────────

  ipcMain.handle('knowledge:upload-pdf', async () => {
    // Open native file dialog — allow multiple files, PDF + TXT + MD
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Upload Product Knowledge Files',
      filters: [
        { name: 'Knowledge Files', extensions: ['pdf', 'txt', 'md', 'text', 'markdown'] },
        { name: 'PDF Files', extensions: ['pdf'] },
        { name: 'Text Files', extensions: ['txt', 'md', 'text', 'markdown'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });

    if (canceled || !filePaths.length) {
      return getPdfService().getStatus(); // Return current status unchanged
    }

    const service = getPdfService();

    // Process each selected file — add to existing index.
    //   onProgress  — emits per-chunk progress so the UI can fill the bar.
    //   onFileAdded — emits an initial status snapshot the moment the file
    //                 enters the service's list (before chunking begins),
    //                 so the new row appears immediately with the bar at 0%.
    for (const filePath of filePaths) {
      await service.addFile(
        filePath,
        (current, total, fileId) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('knowledge:progress', {
              fileId,
              current,
              total,
            });
          }
        },
        () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(
              'knowledge:status-changed',
              service.getStatus()
            );
          }
        }
      );

      // After each file finishes indexing, push a final status snapshot so
      // the renderer flips the row from 'indexing' → 'ready' immediately.
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('knowledge:status-changed', service.getStatus());
      }
    }

    const status = service.getStatus();
    // Persist the status to settings
    updateSettings({ pdfKnowledge: status });
    return status;
  });

  ipcMain.handle('knowledge:get-status', async () => {
    try {
      // IMPORTANT: lazy-init triggers an async restoreFromSettings()
      // that loads the FAISS index from disk. We MUST await it before
      // returning status, otherwise the first call after app launch
      // returns files=[] even when files were previously uploaded.
      const service = getPdfService();
      if (pdfRestorePromise) {
        await pdfRestorePromise;
      }
      const status = service.getStatus();
      // Ensure files array exists for backward compat
      if (!status.files) (status as any).files = [];
      return status;
    } catch {
      // No service yet — return default status
      const settings = getSettings();
      return settings.pdfKnowledge ?? {
        isUploaded: false, fileName: null, files: [],
        indexPath: null, chunkCount: null, uploadedAt: null,
        status: 'none' as const, error: null,
      };
    }
  });

  ipcMain.handle('knowledge:remove', async (_event, fileId?: string) => {
    try {
      const service = getPdfService();
      if (fileId) {
        // Remove single file and rebuild index
        await service.removeFile(fileId);
      } else {
        // Remove all
        await service.remove();
      }
      const status = service.getStatus();
      updateSettings({ pdfKnowledge: status.isUploaded ? status : null });
    } catch {
      updateSettings({ pdfKnowledge: null, productKnowledge: '' });
    }
  });
}
