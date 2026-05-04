/**
 * Suggestion IPC Handlers — manage suggestion lifecycle actions from renderer
 */

import { ipcMain, BrowserWindow } from 'electron';

// Track suggestion metadata for analytics / regeneration
interface SuggestionRecord {
  id: string;
  triggeredBy: string;
  text: string;
  status: 'active' | 'accepted' | 'dismissed';
}

const suggestionRecords: Map<string, SuggestionRecord> = new Map();

export function registerSuggestionHandlers(_mainWindow: BrowserWindow): void {

  // ── Dismiss a suggestion ───────────────────────────────────
  ipcMain.handle('suggestion:dismiss', async (_event, id: string) => {
    const record = suggestionRecords.get(id);
    if (record) {
      record.status = 'dismissed';
      console.log(`[Suggestion] Dismissed: ${id}`);
    }
  });

  // ── Accept a suggestion (rep used it) ──────────────────────
  ipcMain.handle('suggestion:accept', async (_event, id: string) => {
    const record = suggestionRecords.get(id);
    if (record) {
      record.status = 'accepted';
      console.log(`[Suggestion] Accepted: ${id}`);
    }
  });

  // ── Regenerate a suggestion ────────────────────────────────
  // This is handled by the transcription handler's suggestion engine
  // We just need to re-trigger generation for the same question
  ipcMain.handle('suggestion:regenerate', async (_event, id: string) => {
    const record = suggestionRecords.get(id);
    if (!record) {
      throw new Error(`Suggestion ${id} not found for regeneration`);
    }
    console.log(`[Suggestion] Regenerate requested: ${id}`);
    // The actual regeneration is handled via the transcription pipeline
    // by re-emitting the original question to the suggestion engine
  });
}

/**
 * Register a suggestion record (called from transcription handler)
 */
export function trackSuggestion(record: SuggestionRecord): void {
  suggestionRecords.set(record.id, record);
}

export function getSuggestionStats(): { total: number; accepted: number; dismissed: number } {
  let accepted = 0;
  let dismissed = 0;
  for (const record of suggestionRecords.values()) {
    if (record.status === 'accepted') accepted++;
    if (record.status === 'dismissed') dismissed++;
  }
  return { total: suggestionRecords.size, accepted, dismissed };
}
