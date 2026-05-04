/**
 * File Chunker — Extracts text from PDF/TXT/MD files and splits into overlapping chunks
 * for local FAISS indexing. Pure function, no external service dependencies.
 */

import { readFileSync } from 'fs';
import { basename } from 'path';
import { createRequire } from 'module';

export interface PdfChunk {
  text: string;
  page: number;
}

const MAX_CHUNK_CHARS = 2000;   // ~500 tokens
const OVERLAP_CHARS = 400;      // ~100 tokens overlap between chunks

/**
 * Extract text from a PDF file and split into overlapping chunks.
 * Returns an array of { text, page } objects ready for embedding.
 */
export async function chunkPdf(filePath: string): Promise<PdfChunk[]> {
  // Use createRequire to load pdf-parse as CJS — avoids Vite bundling issues
  // and the v1 test-mode bug (dynamic import sets module.parent = null)
  const require = createRequire(import.meta.url);
  const pdfParse = require('pdf-parse/lib/pdf-parse');

  const buffer = readFileSync(filePath);
  const data = await pdfParse(buffer);

  console.log(`[PdfChunker] Extracted ${data.numpages} pages, ${data.text.length} chars`);

  // Split into page-level blocks first
  // pdf-parse separates pages with form-feed or multiple newlines
  const pageTexts = splitByPages(data.text, data.numpages);

  // Now chunk each page's text with overlap
  const chunks: PdfChunk[] = [];

  for (let pageIdx = 0; pageIdx < pageTexts.length; pageIdx++) {
    const pageText = pageTexts[pageIdx].trim();
    if (!pageText) continue;

    const pageNum = pageIdx + 1;

    // Split page text into paragraphs
    const paragraphs = pageText.split(/\n\s*\n/).filter(p => p.trim().length > 0);

    let currentChunk = '';

    for (const para of paragraphs) {
      const cleaned = para.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;

      if (currentChunk.length + cleaned.length + 1 > MAX_CHUNK_CHARS && currentChunk.length > 0) {
        // Save current chunk
        chunks.push({ text: currentChunk.trim(), page: pageNum });

        // Start new chunk with overlap from end of previous
        const overlapStart = Math.max(0, currentChunk.length - OVERLAP_CHARS);
        currentChunk = currentChunk.slice(overlapStart) + '\n\n' + cleaned;
      } else {
        currentChunk += (currentChunk ? '\n\n' : '') + cleaned;
      }
    }

    // Flush remaining text for this page
    if (currentChunk.trim()) {
      chunks.push({ text: currentChunk.trim(), page: pageNum });
    }
  }

  console.log(`[PdfChunker] Created ${chunks.length} chunks from ${data.numpages} pages`);
  return chunks;
}

/**
 * Extract text from a TXT or MD file and split into overlapping chunks.
 */
export async function chunkTextFile(filePath: string): Promise<PdfChunk[]> {
  const fileName = basename(filePath);
  const fullText = readFileSync(filePath, 'utf-8');

  console.log(`[TextChunker] Read ${fileName}: ${fullText.length} chars`);

  if (!fullText.trim()) {
    console.warn(`[TextChunker] File is empty: ${fileName}`);
    return [];
  }

  const chunks: PdfChunk[] = [];
  // Split by paragraphs (double newlines or markdown headers)
  const sections = fullText.split(/\n\s*\n/).filter(s => s.trim().length > 0);

  let currentChunk = '';
  let chunkPage = 1; // Use sequential "page" numbers for text files

  for (const section of sections) {
    const cleaned = section.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    if (currentChunk.length + cleaned.length + 1 > MAX_CHUNK_CHARS && currentChunk.length > 0) {
      chunks.push({ text: currentChunk.trim(), page: chunkPage++ });

      // Start new chunk with overlap
      const overlapStart = Math.max(0, currentChunk.length - OVERLAP_CHARS);
      currentChunk = currentChunk.slice(overlapStart) + '\n\n' + cleaned;
    } else {
      currentChunk += (currentChunk ? '\n\n' : '') + cleaned;
    }
  }

  if (currentChunk.trim()) {
    chunks.push({ text: currentChunk.trim(), page: chunkPage });
  }

  console.log(`[TextChunker] Created ${chunks.length} chunks from ${fileName}`);
  return chunks;
}

/**
 * Split full PDF text into per-page segments.
 * pdf-parse uses form-feed (\f) between pages in most PDFs.
 */
function splitByPages(fullText: string, numPages: number): string[] {
  // Try form-feed split first
  const byFormFeed = fullText.split('\f');
  if (byFormFeed.length >= numPages * 0.8) {
    return byFormFeed;
  }

  // Fallback: split evenly by character count
  const charsPerPage = Math.ceil(fullText.length / numPages);
  const pages: string[] = [];
  for (let i = 0; i < fullText.length; i += charsPerPage) {
    pages.push(fullText.slice(i, i + charsPerPage));
  }
  return pages;
}
