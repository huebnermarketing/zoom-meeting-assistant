/**
 * ZoomCaptionReader — Reads Zoom's live captions via macOS Accessibility APIs
 *
 * APPROACH (v5 — native speaker detection):
 *
 * The native Swift binary now sends TWO message types:
 *   {"type":"speaker","name":"Jay Pandya","timestamp":...}   — speaker changed
 *   {"type":"caption","text":"Hello everyone","timestamp":...} — speech text
 *
 * We track the current speaker from "speaker" messages and tag each
 * caption with that speaker's name + me/other role.
 *
 * Zoom's caption panel REWRITES earlier text, so we do delta tracking
 * only on silence (2.5s).
 */

import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { isLocalSpeaker } from './zoom-name-detector';
import type { TranscriptEntry } from '../../src/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SILENCE_MS = 1800;
const MIN_WORDS = 4;

// ── Filters ──────────────────────────────────────────────────────

const IGNORE_EXACT = new Set([
  'ai companion', 'basic', 'suggested prompts', 'try on the web',
  'you have turned on live transcription', 'live transcription has started',
  'live transcription is on', 'this meeting is being transcribed',
  'ai can make mistakes. review for accuracy.',
  'full transcript', 'show captions', 'hide captions',
  'stop transcript', 'save transcript', 'view full transcript',
  'no meetings scheduled', 'less than a minute',
  'closed caption is turned on', 'closed captions turned on',
  'live transcript is turned on',
]);

const IGNORE_PATTERNS: RegExp[] = [
  /^time left\s+\d/i,
  /^\d{1,2}:\d{2}/,
  /running out of time/i,
  /zoom workplace/i,
  /keep the conversation going/i,
  /cloud storage/i,
  /when you upgrade/i,
  /annual plan/i,
  /clips plus/i,
  /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+\d/i,
  /no meetings scheduled/i,
  /you have turned on/i,
  /live transcription (has|is)/i,
  /live transcript is turned on/i,
  /closed caption/i,
  /this meeting is being/i,
  /save up to \d+%/i,
  /10\s*gb/i,
  /meetings? up to 30 hours/i,
  /unlimited ai/i,
  /host meetings up to/i,
  /stay connected to what/i,
];

function shouldIgnore(text: string): boolean {
  const lower = text.toLowerCase().trim();
  if (lower.length <= 1) return true;
  if (IGNORE_EXACT.has(lower)) return true;
  for (const pat of IGNORE_PATTERNS) {
    if (pat.test(text)) return true;
  }
  return false;
}

function stripJunk(text: string): string {
  text = text.replace(/Time left\s+\d{2}:\d{2}/gi, '');
  return text.replace(/\s{2,}/g, ' ').trim();
}

// ── Binary path ──────────────────────────────────────────────────

function getBinaryPath(): string {
  const isWin = process.platform === 'win32';
  const binaryName = isWin ? 'zoom-captions.exe' : 'zoom-captions';
  const folder = isWin ? 'screencapture-win' : 'screencapture';

  const candidates = [
    // Production (asar unpacked) — must be first since __dirname is inside app.asar in prod
    join(process.resourcesPath ?? '', 'app.asar.unpacked', 'native', folder, binaryName),
    // Production (not in asar)
    join(process.resourcesPath ?? '', 'native', folder, binaryName),
    // Development: dist-electron/../native/<folder>/<binaryName>
    join(__dirname, '..', 'native', folder, binaryName),
    join(__dirname, '..', '..', 'native', folder, binaryName),
  ];
  console.log('[ZoomCaptions] Searching for binary in:', candidates);
  for (const p of candidates) {
    if (existsSync(p)) {
      console.log('[ZoomCaptions] Found binary at:', p);
      return p;
    }
  }
  throw new Error('Zoom caption reader binary not found. Searched: ' + candidates.join(', '));
}

// ── Find new content by comparing against previously emitted text ─

function extractNewContent(fullText: string, lastEmitted: string): string {
  if (!lastEmitted) return fullText;

  if (fullText.startsWith(lastEmitted)) {
    return fullText.slice(lastEmitted.length).trim();
  }

  for (let len = Math.min(80, lastEmitted.length); len >= 20; len -= 10) {
    const suffix = lastEmitted.slice(-len);
    const idx = fullText.indexOf(suffix);
    if (idx >= 0) {
      return fullText.slice(idx + suffix.length).trim();
    }
  }

  const sentences = lastEmitted.split(/[.?!]\s+/);
  const lastSentence = sentences[sentences.length - 1]?.trim();
  if (lastSentence && lastSentence.length >= 15) {
    const idx = fullText.lastIndexOf(lastSentence);
    if (idx >= 0) {
      return fullText.slice(idx + lastSentence.length).trim();
    }
  }

  return fullText;
}

// ── Main class ───────────────────────────────────────────────────

export class ZoomCaptionReader extends EventEmitter {
  private process: ChildProcess | null = null;
  private entryCounter = 0;

  // The latest FULL text from Zoom's caption panel
  private latestFullText = '';

  // Everything we've already emitted (accumulated)
  private emittedText = '';

  // Current speaker name — set by "speaker" messages from native binary
  private currentSpeaker: string = 'Participant';

  // Silence timer
  private timer: NodeJS.Timeout | null = null;

  // Whether we received any new text since last flush
  private hasNewText = false;

  async start(): Promise<void> {
    const binaryPath = getBinaryPath();
    console.log(`[ZoomCaptions] Starting reader: ${binaryPath}`);

    this.process = spawn(binaryPath, [], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let buffer = '';
    this.process.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          this.handleMessage(JSON.parse(line));
        } catch (_) {}
      }
    });

    this.process.stderr?.on('data', (data) => {
      console.log('[ZoomCaptions]', data.toString().trim());
    });

    this.process.on('error', (err) => {
      console.error('[ZoomCaptions] Process error:', err.message);
      this.emit('error', err);
    });

    this.process.on('close', (code) => {
      console.log(`[ZoomCaptions] Process exited: code=${code}`);
      this.flush();
      this.process = null;
    });
  }

  private handleMessage(msg: any): void {
    // ── Status messages ──
    if (msg.type === 'status') {
      console.log(`[ZoomCaptions] Status: ${msg.status} ${msg.message || ''}`);
      if (msg.status === 'permission_needed') {
        this.emit('error', new Error(
          'Accessibility permission needed. Grant in System Settings > Privacy & Security > Accessibility.'
        ));
      }
      return;
    }

    // ── Speaker change messages (from native binary) ──
    if (msg.type === 'speaker' && msg.name) {
      const newSpeaker = (msg.name as string).trim();
      if (newSpeaker && newSpeaker !== this.currentSpeaker) {
        // Flush previous speaker's buffered text before switching
        this.flush(msg.timestamp);
        this.currentSpeaker = newSpeaker;
        console.log(`[ZoomCaptions] 🎤 Speaker → "${newSpeaker}"`);
      }
      return;
    }

    // ── Caption (speech) messages ──
    if (msg.type !== 'caption') return;

    const rawText = (msg.text ?? '').trim();
    if (!rawText) return;
    if (shouldIgnore(rawText)) return;

    // Store the latest full text. Delta extraction happens on flush.
    if (rawText !== this.latestFullText) {
      this.latestFullText = rawText;
      this.hasNewText = true;

      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(msg.timestamp), SILENCE_MS);
    }
  }

  private flush(timestamp?: number): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (!this.hasNewText || !this.latestFullText) return;
    this.hasNewText = false;

    const cleanLatest = stripJunk(this.latestFullText);

    let newContent = extractNewContent(cleanLatest, this.emittedText);
    newContent = stripJunk(newContent);

    if (!newContent) return;

    const wordCount = newContent.split(/\s+/).filter(Boolean).length;
    if (wordCount < MIN_WORDS) {
      console.log(`[ZoomCaptions] Skipping short (${wordCount} words): "${newContent}"`);
      return;
    }

    this.emittedText = cleanLatest;

    // Determine me vs other using name from Settings
    const isMe = isLocalSpeaker(this.currentSpeaker);
    const speakerRole: 'me' | 'other' = isMe ? 'me' : 'other';

    // Clean display name — strip "(Host, Me)" annotations
    const displayName = this.currentSpeaker
      .replace(/\s*\(.*?\)\s*/g, '')
      .trim() || 'Participant';

    this.entryCounter++;
    console.log(
      `[ZoomCaptions] ✓ #${this.entryCounter} [${speakerRole}/${displayName}]: "${newContent}"`
    );

    this.emit('transcript', {
      id: `zoom-${this.entryCounter}-${Date.now()}`,
      speaker: speakerRole,
      speakerName: displayName,
      text: newContent,
      timestamp: timestamp || Date.now(),
      isFinal: true,
      confidence: 1.0,
    } as TranscriptEntry);
  }

  async stop(): Promise<void> {
    this.flush();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.process) {
      this.process.kill('SIGTERM');
      this.process = null;
    }
  }
}
