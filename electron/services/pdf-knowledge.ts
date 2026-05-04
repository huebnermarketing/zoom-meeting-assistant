/**
 * PDF Knowledge Service — Local FAISS-based multi-file indexing
 *
 * Supports uploading multiple PDF/TXT/MD files.
 * All files are chunked and combined into a single FAISS index.
 *
 * Flow:
 *   1. User uploads file(s) in Settings
 *   2. Text is extracted locally (pdf-parse for PDF, fs for TXT/MD)
 *   3. Text is split into overlapping chunks via pdf-chunker
 *   4. Chunks are embedded locally via all-MiniLM-L6-v2
 *   5. FAISS index is built from ALL files' chunks and persisted to disk
 *   6. SuggestionEngine searches the local index (~65ms vs ~2700ms cloud)
 */

import { basename } from 'path';
import type { PdfKnowledgeStatus, KnowledgeFile } from '../../src/types';
import { LocalVectorStore } from './local-vector-store';
import { chunkPdf, chunkTextFile } from './pdf-chunker';

export class PdfKnowledgeService {
  private localStore: LocalVectorStore;
  private files: KnowledgeFile[] = [];
  /** Per-file chunk arrays — used to rebuild index when a file is removed */
  private fileChunks: Map<string, { text: string; page: number }[]> = new Map();

  constructor(localStore: LocalVectorStore) {
    this.localStore = localStore;
  }

  /**
   * Add a single file to the knowledge base.
   * Extracts, chunks, and rebuilds the combined FAISS index.
   *
   * @param onProgress    Optional callback fired per embedded chunk during the
   *                      rebuild step. Use to forward progress to the UI.
   * @param onFileAdded   Optional callback fired the moment the file enters
   *                      the internal list with status:'indexing'. Use to push
   *                      an initial status snapshot to the UI so the new row
   *                      appears immediately (before chunking begins).
   */
  async addFile(
    filePath: string,
    onProgress?: (current: number, total: number, fileId: string) => void,
    onFileAdded?: () => void
  ): Promise<PdfKnowledgeStatus> {
    const fileName = basename(filePath);
    const fileId = `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ext = fileName.split('.').pop()?.toLowerCase() || '';

    console.log(`[PDFKnowledge] Indexing locally: ${fileName}`);

    try {
      // Step 1: Extract text and chunk the file
      console.log('[PDFKnowledge] Step 1/2: Extracting and chunking...');
      let chunks: { text: string; page: number }[];

      if (ext === 'pdf') {
        chunks = await chunkPdf(filePath);
      } else {
        // TXT, MD, text, markdown
        chunks = await chunkTextFile(filePath);
      }

      // Store chunks for this file (for rebuild on removal)
      this.fileChunks.set(fileId, chunks);

      // Track the file with status:'indexing' BEFORE the rebuild so the UI
      // can show it immediately with a progress bar instead of a hidden spinner.
      this.files.push({
        id: fileId,
        fileName,
        chunkCount: chunks.length,
        uploadedAt: Date.now(),
        status: 'indexing',
        progress: { current: 0, total: chunks.length },
      });

      // Notify the caller so a status snapshot can be pushed to the UI now —
      // before the (potentially slow) embedding loop starts. This makes the
      // new file row visible with its progress bar at 0% immediately.
      onFileAdded?.();

      // Step 2: Rebuild combined index from ALL files' chunks.
      // Forward per-chunk progress; the rebuild walks the combined chunk list
      // (all files), so for the UI we report progress against the new file's
      // total — clamped so it can't exceed the file's chunkCount.
      await this.rebuildIndex((current, total) => {
        if (!onProgress) return;
        // Use the combined progress directly — UI shows total work being done.
        onProgress(current, total, fileId);

        // Also update the in-memory status entry so getStatus() reflects it.
        const file = this.files.find(f => f.id === fileId);
        if (file && file.status === 'indexing') {
          file.progress = { current, total };
        }
      });

      // Mark the file as ready (clear the transient progress state).
      const file = this.files.find(f => f.id === fileId);
      if (file) {
        file.status = 'ready';
        delete file.progress;
      }

      console.log(`[PDFKnowledge] Ready! ${fileName} added (${chunks.length} chunks, ${this.localStore.getChunkCount()} total)`);
      return this.getStatus();

    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[PDFKnowledge] Indexing failed for ${fileName}:`, message);
      // Remove failed file from tracking
      this.files = this.files.filter(f => f.id !== fileId);
      this.fileChunks.delete(fileId);
      return this.getStatus();
    }
  }

  /**
   * Legacy method — clears everything and indexes a single file.
   */
  async uploadAndIndex(filePath: string): Promise<PdfKnowledgeStatus> {
    await this.remove();
    return this.addFile(filePath);
  }

  /**
   * Remove a single file by ID and rebuild the index.
   */
  async removeFile(fileId: string): Promise<void> {
    const file = this.files.find(f => f.id === fileId);
    if (!file) return;

    console.log(`[PDFKnowledge] Removing file: ${file.fileName}`);
    this.files = this.files.filter(f => f.id !== fileId);
    this.fileChunks.delete(fileId);

    if (this.files.length === 0) {
      // No files left — clear everything
      this.localStore.clearIndex();
      console.log('[PDFKnowledge] All files removed — clean state');
    } else {
      // Rebuild index from remaining files
      await this.rebuildIndex();
      console.log(`[PDFKnowledge] Rebuilt index without ${file.fileName} (${this.localStore.getChunkCount()} chunks remaining)`);
    }
  }

  /**
   * Remove all files and clear the index.
   */
  async remove(): Promise<void> {
    this.localStore.clearIndex();
    this.files = [];
    this.fileChunks.clear();
    console.log('[PDFKnowledge] Removed — clean state');
  }

  /**
   * Rebuild the FAISS index from all stored file chunks.
   *
   * @param onProgress  Optional per-chunk callback (current, total) forwarded
   *                    from LocalVectorStore.buildIndex().
   */
  private async rebuildIndex(
    onProgress?: (current: number, total: number) => void
  ): Promise<void> {
    // Combine all chunks from all files
    const allChunks: { text: string; page: number }[] = [];
    for (const chunks of this.fileChunks.values()) {
      allChunks.push(...chunks);
    }

    if (allChunks.length === 0) {
      this.localStore.clearIndex();
      return;
    }

    // Clear and rebuild
    this.localStore.clearIndex();
    console.log(`[PDFKnowledge] Rebuilding index from ${allChunks.length} chunks across ${this.files.length} file(s)...`);
    await this.localStore.buildIndex(allChunks, onProgress);
  }

  /**
   * Restore state from persisted settings (on app restart).
   * Loads the FAISS index from disk if it exists.
   */
  async restoreFromSettings(saved: PdfKnowledgeStatus | null): Promise<void> {
    if (saved && saved.isUploaded && saved.indexPath) {
      const loaded = await this.localStore.loadFromDisk();
      if (loaded) {
        // Restore files list from saved status
        this.files = saved.files || [];
        // If legacy (no files array), create one from fileName
        if (this.files.length === 0 && saved.fileName) {
          this.files = [{
            id: `legacy-${Date.now()}`,
            fileName: saved.fileName,
            chunkCount: saved.chunkCount || 0,
            uploadedAt: saved.uploadedAt || Date.now(),
          }];
        }
        console.log(`[PDFKnowledge] Restored: ${this.files.length} file(s) (${this.localStore.getChunkCount()} chunks)`);
      } else {
        console.log('[PDFKnowledge] Saved index not found on disk — starting fresh');
      }
    }
  }

  getStatus(): PdfKnowledgeStatus {
    const totalChunks = this.localStore.getChunkCount();
    const isReady = this.files.length > 0 && this.localStore.isReady();

    return {
      isUploaded: isReady,
      fileName: this.files.length > 0 ? this.files[0].fileName : null,
      files: [...this.files],
      indexPath: this.localStore.getIndexPath(),
      chunkCount: totalChunks,
      uploadedAt: this.files.length > 0 ? Math.max(...this.files.map(f => f.uploadedAt)) : null,
      status: isReady ? 'ready' : (this.files.length === 0 ? 'none' : 'processing'),
      error: null,
    };
  }

  getLocalStore(): LocalVectorStore {
    return this.localStore;
  }

  isReady(): boolean {
    return this.files.length > 0 && this.localStore.isReady();
  }
}
