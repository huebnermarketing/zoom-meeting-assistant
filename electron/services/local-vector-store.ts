/**
 * Local Vector Store — FAISS + Xenova/transformers for in-process
 * embedding and vector search. Replaces OpenAI's cloud vector store.
 *
 * Memory: 800 vectors * 384 dims * 4 bytes = ~1.2MB (trivial)
 * Search: <5ms for 800 vectors
 * Embed:  ~50-80ms per query on Apple Silicon
 */

import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

export interface VectorSearchResult {
  text: string;
  score: number;
  page?: number;
}

export interface ChunkData {
  text: string;
  page?: number;
}

export class LocalVectorStore {
  private embedder: any = null;
  private index: any = null;          // faiss-node IndexFlatIP
  private chunks: ChunkData[] = [];
  private modelReady = false;
  private indexDir: string;
  private modelDir: string;
  private dimension = 384;            // all-MiniLM-L6-v2

  constructor() {
    const userData = app.getPath('userData');
    this.indexDir = path.join(userData, 'faiss-index');
    this.modelDir = path.join(userData, 'models');

    // Ensure directories exist
    fs.mkdirSync(this.indexDir, { recursive: true });
    fs.mkdirSync(this.modelDir, { recursive: true });
  }

  // ─── Embedder ────────────────────────────────────────────────

  /**
   * Load the MiniLM embedding model. Downloads ~30MB on first run,
   * cached in app data directory after that.
   */
  async initEmbedder(onProgress?: (percent: number) => void): Promise<void> {
    if (this.modelReady) return;

    console.log('[LocalVectorStore] Loading embedding model...');
    const startMs = Date.now();

    // Dynamic import — @xenova/transformers is ESM
    const { pipeline, env } = await import('@xenova/transformers');

    // Cache models in app data so they persist across sessions
    env.cacheDir = this.modelDir;
    // Don't use remote models from browser — we're in Node.js
    env.allowRemoteModels = true;
    env.allowLocalModels = true;

    this.embedder = await pipeline(
      'feature-extraction',
      'Xenova/all-MiniLM-L6-v2',
      {
        progress_callback: (data: any) => {
          if (data.status === 'progress' && onProgress) {
            onProgress(Math.round(data.progress));
          }
        },
      }
    );

    this.modelReady = true;
    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`[LocalVectorStore] Model loaded in ${elapsed}s`);
  }

  /**
   * Generate a 384-dim normalized embedding for a text string.
   */
  private async embed(text: string): Promise<number[]> {
    if (!this.embedder) throw new Error('Embedder not initialized — call initEmbedder() first');

    const result = await this.embedder(text, { pooling: 'mean', normalize: true });
    return Array.from(result.data as Float32Array);
  }

  // ─── Index Building ──────────────────────────────────────────

  /**
   * Build a FAISS index from text chunks. Embeds all chunks and stores
   * them in an in-memory IndexFlatIP (inner product = cosine similarity
   * when vectors are normalized).
   */
  async buildIndex(
    textChunks: ChunkData[],
    onProgress?: (current: number, total: number) => void
  ): Promise<void> {
    await this.initEmbedder();

    console.log(`[LocalVectorStore] Building index from ${textChunks.length} chunks...`);
    const startMs = Date.now();

    // Dynamic import — faiss-node is a native addon (ESM wraps CJS in .default)
    const faissModule = await import('faiss-node');
    const faiss = (faissModule as any).default ?? faissModule;

    this.index = new faiss.IndexFlatIP(this.dimension);
    this.chunks = textChunks;

    // Embed all chunks
    for (let i = 0; i < textChunks.length; i++) {
      const vec = await this.embed(textChunks[i].text);
      this.index.add(vec);

      if (onProgress) onProgress(i + 1, textChunks.length);

      // Log progress every 50 chunks
      if ((i + 1) % 50 === 0 || i === textChunks.length - 1) {
        console.log(`[LocalVectorStore] Embedded ${i + 1}/${textChunks.length} chunks`);
      }
    }

    const elapsed = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(`[LocalVectorStore] Index built in ${elapsed}s (${textChunks.length} vectors)`);

    // Persist to disk
    this.saveToDisk();
  }

  // ─── Search ──────────────────────────────────────────────────

  /**
   * Search the FAISS index for the top-K most similar chunks.
   * Returns results sorted by relevance (highest score first).
   */
  async search(query: string, topK = 3): Promise<VectorSearchResult[]> {
    if (!this.index || this.chunks.length === 0) {
      throw new Error('No index loaded — call buildIndex() or loadFromDisk() first');
    }

    // Ensure embedder is loaded — required when index was loaded from disk
    // without going through buildIndex() (which initializes the embedder).
    await this.initEmbedder();

    // Step A: Embed the query locally
    const embedStart = Date.now();
    const queryVec = await this.embed(query);
    const embedMs = Date.now() - embedStart;

    // Step B: FAISS similarity search
    const searchStart = Date.now();
    const { distances, labels } = this.index.search(queryVec, topK);
    const searchMs = Date.now() - searchStart;

    console.log(`[LocalVectorStore] ⏱ Embed=${embedMs}ms | FAISS=${searchMs}ms | Total=${embedMs + searchMs}ms`);

    const results: VectorSearchResult[] = [];
    for (let i = 0; i < labels.length; i++) {
      const idx = labels[i];
      if (idx >= 0 && idx < this.chunks.length) {
        results.push({
          text: this.chunks[idx].text,
          score: distances[i],
          page: this.chunks[idx].page,
        });
      }
    }

    return results;
  }

  // ─── Persistence ─────────────────────────────────────────────

  /**
   * Save the FAISS index and chunk metadata to disk.
   */
  private saveToDisk(): void {
    if (!this.index) return;

    const indexPath = path.join(this.indexDir, 'index.faiss');
    const chunksPath = path.join(this.indexDir, 'chunks.json');
    const metaPath = path.join(this.indexDir, 'meta.json');

    this.index.write(indexPath);
    fs.writeFileSync(chunksPath, JSON.stringify(this.chunks));
    fs.writeFileSync(metaPath, JSON.stringify({
      chunkCount: this.chunks.length,
      dimension: this.dimension,
      createdAt: Date.now(),
    }));

    console.log(`[LocalVectorStore] Saved index to disk (${this.chunks.length} vectors)`);
  }

  /**
   * Load a previously saved FAISS index from disk.
   * Returns true if successful, false if no index exists.
   */
  async loadFromDisk(): Promise<boolean> {
    const indexPath = path.join(this.indexDir, 'index.faiss');
    const chunksPath = path.join(this.indexDir, 'chunks.json');

    if (!fs.existsSync(indexPath) || !fs.existsSync(chunksPath)) {
      console.log('[LocalVectorStore] No persisted index found');
      return false;
    }

    try {
      const faissModule = await import('faiss-node');
      const faiss = (faissModule as any).default ?? faissModule;
      this.index = faiss.IndexFlatIP.read(indexPath);
      this.chunks = JSON.parse(fs.readFileSync(chunksPath, 'utf-8'));

      console.log(`[LocalVectorStore] Loaded index from disk (${this.chunks.length} vectors)`);
      return true;
    } catch (err) {
      console.error('[LocalVectorStore] Failed to load index from disk:', err);
      this.clearIndex();
      return false;
    }
  }

  /**
   * Delete the persisted index from disk and reset in-memory state.
   */
  clearIndex(): void {
    this.index = null;
    this.chunks = [];

    const files = ['index.faiss', 'chunks.json', 'meta.json'];
    for (const f of files) {
      const p = path.join(this.indexDir, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }

    console.log('[LocalVectorStore] Index cleared');
  }

  // ─── Status ──────────────────────────────────────────────────

  isReady(): boolean {
    return this.index !== null && this.chunks.length > 0;
  }

  getChunkCount(): number {
    return this.chunks.length;
  }

  getIndexPath(): string {
    return this.indexDir;
  }
}
