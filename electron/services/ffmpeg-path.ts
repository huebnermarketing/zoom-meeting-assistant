/**
 * ffmpeg-path — Resolve the bundled ffmpeg binary from ffmpeg-static
 *
 * In development: node_modules/ffmpeg-static/ffmpeg
 * In production (asar unpacked): resources/app.asar.unpacked/node_modules/ffmpeg-static/ffmpeg
 *
 * Falls back to system 'ffmpeg' if the bundled binary isn't found.
 */

import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let cachedPath: string | null = null;

export function getFFmpegPath(): string {
  if (cachedPath) return cachedPath;

  // Try bundled ffmpeg-static binary (relative to dist-electron/)
  const candidates = [
    // Development: relative to electron/services/ → ../../node_modules/
    join(__dirname, '..', '..', 'node_modules', 'ffmpeg-static', 'ffmpeg'),
    // Development alt: relative to dist-electron/ → ../node_modules/
    join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg'),
    // Production (asar unpacked)
    join(process.resourcesPath ?? '', 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', 'ffmpeg'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      console.log(`[ffmpeg] Using bundled binary: ${candidate}`);
      cachedPath = candidate;
      return candidate;
    }
  }

  // Fallback to system ffmpeg
  console.warn('[ffmpeg] Bundled binary not found, falling back to system ffmpeg');
  cachedPath = 'ffmpeg';
  return 'ffmpeg';
}
