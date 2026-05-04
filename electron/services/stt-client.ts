/**
 * WhisperSTTClient — Transcription via OpenAI Whisper API
 *
 * Key features:
 *   1. Silence detection — skips sending quiet audio to Whisper (saves money + avoids garbage)
 *   2. 5-second buffered chunks with 0.5s overlap
 *   3. Deduplication of overlapping text between chunks
 *   4. Whisper hallucination filtering — detects and drops common Whisper artifacts
 */

import OpenAI from 'openai';
import { EventEmitter } from 'events';
import type { TranscriptEntry } from '../../src/types';

interface WhisperConfig {
  apiKey: string;
  chunkDurationSec?: number;
  overlapSec?: number;
  language?: string;
  /** RMS threshold below which audio is considered silence (0-1, default: 0.01) */
  silenceThreshold?: number;
}

// Common Whisper hallucinations when given silence/noise
const HALLUCINATION_PATTERNS = [
  /^\.+$/,                              // Just dots
  /^(you|you\.)$/i,                     // Single "you"
  /^thanks? (for watching|for listening)/i,
  /^(bye|goodbye|see you)\.?$/i,
  /^(subscribe|like and subscribe)/i,
  /^(music|applause|\[music\]|\[applause\])/i,
  /^(uh|um|hmm|ah|oh)\.?$/i,
  /^\.$/,
  /^\s*$/,
  /^(the|a|an|and|or|but|in|on|at|to|for)\.?$/i,  // Single filler word
  /^thank you\.?$/i,
  /^please subscribe/i,
  /^(silence|quiet|background noise)/i,
  /^subtitles by/i,
  /^copyright/i,
  /^www\./i,
  /^I'm going to/i,                     // Common hallucination start
];

export class WhisperSTTClient extends EventEmitter {
  private openai: OpenAI;
  private audioBuffer: Buffer[] = [];
  private bufferDurationMs = 0;
  private chunkDurationMs: number;
  private overlapMs: number;
  private flushTimer: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private entryCounter = 0;
  private language: string;
  private lastTranscriptText = '';
  private silenceThreshold: number;
  private consecutiveSilentChunks = 0;

  // Constants for PCM format
  private readonly SAMPLE_RATE = 16000;
  private readonly BYTES_PER_SAMPLE = 2; // 16-bit
  private readonly CHANNELS = 1;

  constructor(config: WhisperConfig) {
    super();
    this.openai = new OpenAI({ apiKey: config.apiKey });
    this.chunkDurationMs = (config.chunkDurationSec ?? 5) * 1000;
    this.overlapMs = (config.overlapSec ?? 0.5) * 1000;
    this.language = config.language ?? 'en';
    this.silenceThreshold = config.silenceThreshold ?? 0.01;
    console.log(`[WhisperSTT] Initialized: chunk=${this.chunkDurationMs}ms, overlap=${this.overlapMs}ms, silenceThreshold=${this.silenceThreshold}`);
  }

  /**
   * Feed raw PCM audio data into the buffer.
   */
  feedAudio(pcmBuffer: Buffer): void {
    this.audioBuffer.push(pcmBuffer);
    this.bufferDurationMs += this.pcmDurationMs(pcmBuffer);

    if (this.bufferDurationMs >= this.chunkDurationMs && !this.isProcessing) {
      this.flushAndTranscribe();
    }
  }

  async flush(): Promise<void> {
    if (this.audioBuffer.length > 0) {
      await this.flushAndTranscribe();
    }
  }

  startAutoFlush(): void {
    this.flushTimer = setInterval(() => {
      if (this.bufferDurationMs > 2000 && !this.isProcessing) {
        this.flushAndTranscribe();
      }
    }, this.chunkDurationMs);
  }

  stopAutoFlush(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /**
   * Compute RMS energy of a PCM buffer to detect silence.
   */
  private computeRMS(pcmData: Buffer): number {
    let sumSquares = 0;
    const samples = pcmData.length / this.BYTES_PER_SAMPLE;
    if (samples === 0) return 0;

    for (let i = 0; i < pcmData.length; i += this.BYTES_PER_SAMPLE) {
      const sample = pcmData.readInt16LE(i) / 32768;
      sumSquares += sample * sample;
    }
    return Math.sqrt(sumSquares / samples);
  }

  /**
   * Check if the text matches known Whisper hallucination patterns.
   */
  private isHallucination(text: string): boolean {
    const trimmed = text.trim();
    if (trimmed.length < 3) return true; // Too short to be real speech

    for (const pattern of HALLUCINATION_PATTERNS) {
      if (pattern.test(trimmed)) {
        console.log(`[WhisperSTT] Filtered hallucination: "${trimmed}"`);
        return true;
      }
    }

    // If the same text repeats 3+ times, it's a hallucination
    if (trimmed === this.lastTranscriptText) {
      console.log(`[WhisperSTT] Filtered duplicate: "${trimmed}"`);
      return true;
    }

    return false;
  }

  /**
   * Concatenate buffered PCM, check for silence, convert to WAV, send to Whisper
   */
  private async flushAndTranscribe(): Promise<void> {
    if (this.audioBuffer.length === 0) return;

    this.isProcessing = true;

    // Grab the current buffer contents
    const pcmChunks = [...this.audioBuffer];
    const pcmData = Buffer.concat(pcmChunks);
    const durationMs = this.pcmDurationMs(pcmData);

    // Keep overlap for next chunk
    const overlapBytes = this.msToBytes(this.overlapMs);
    if (pcmData.length > overlapBytes) {
      this.audioBuffer = [pcmData.subarray(pcmData.length - overlapBytes)];
      this.bufferDurationMs = this.overlapMs;
    } else {
      this.audioBuffer = [];
      this.bufferDurationMs = 0;
    }

    // ── Silence detection ────────────────────────────────────
    const rms = this.computeRMS(pcmData);
    console.log(`[WhisperSTT] Chunk: ${Math.round(durationMs)}ms, RMS=${rms.toFixed(4)}, threshold=${this.silenceThreshold}`);

    if (rms < this.silenceThreshold) {
      this.consecutiveSilentChunks++;
      console.log(`[WhisperSTT] Silent chunk #${this.consecutiveSilentChunks} — skipping Whisper API call`);

      // Emit listening indicator only on first silent chunk
      if (this.consecutiveSilentChunks === 1) {
        this.emit('interim', {
          id: `interim-${Date.now()}`,
          speaker: 'other',
          speakerName: 'Participant',
          text: '...',
          timestamp: Date.now(),
          isFinal: false,
          confidence: 0,
        } as TranscriptEntry);
      }

      this.isProcessing = false;
      return;
    }

    this.consecutiveSilentChunks = 0;

    // Emit interim status
    this.emit('interim', {
      id: `interim-${Date.now()}`,
      speaker: 'other',
          speakerName: 'Participant',
      text: '...',
      timestamp: Date.now(),
      isFinal: false,
      confidence: 0,
    } as TranscriptEntry);

    try {
      const wavBuffer = this.pcmToWav(pcmData);

      const audioFile = new File(
        [wavBuffer as unknown as BlobPart],
        'audio.wav',
        { type: 'audio/wav' }
      );

      console.log(`[WhisperSTT] Sending ${Math.round(durationMs)}ms audio to Whisper API...`);
      const startTime = Date.now();

      const response = await this.openai.audio.transcriptions.create({
        model: 'whisper-1',
        file: audioFile,
        language: this.language,
        response_format: 'verbose_json',
        timestamp_granularities: ['word'],
      });

      const elapsed = Date.now() - startTime;
      const text = response.text?.trim();
      console.log(`[WhisperSTT] Response in ${elapsed}ms: "${text}"`);

      if (text && text.length > 0 && !this.isHallucination(text)) {
        const deduplicatedText = this.deduplicateOverlap(text);

        if (deduplicatedText.length > 2 && !this.isHallucination(deduplicatedText)) {
          this.lastTranscriptText = text;
          this.entryCounter++;

          const entry: TranscriptEntry = {
            id: `whisper-${this.entryCounter}-${Date.now()}`,
            speaker: 'other',
          speakerName: 'Participant',
            text: deduplicatedText,
            timestamp: Date.now(),
            isFinal: true,
            confidence: 1.0,
          };

          console.log(`[WhisperSTT] Emitting transcript #${this.entryCounter}: "${deduplicatedText}"`);
          this.emit('transcript', entry);
        } else {
          console.log(`[WhisperSTT] Deduplicated text too short or hallucination, skipping`);
        }
      } else {
        console.log(`[WhisperSTT] Empty or hallucinated response, skipping`);
      }
    } catch (err) {
      console.error('[WhisperSTT] Transcription failed:', err);
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    } finally {
      this.isProcessing = false;
    }
  }

  private deduplicateOverlap(newText: string): string {
    if (!this.lastTranscriptText) return newText;

    const prevWords = this.lastTranscriptText.split(/\s+/);
    const newWords = newText.split(/\s+/);

    for (let overlap = Math.min(5, prevWords.length, newWords.length); overlap > 0; overlap--) {
      const prevTail = prevWords.slice(-overlap).join(' ').toLowerCase();
      const newHead = newWords.slice(0, overlap).join(' ').toLowerCase();

      if (prevTail === newHead) {
        return newWords.slice(overlap).join(' ');
      }
    }

    return newText;
  }

  private pcmToWav(pcmData: Buffer): Buffer {
    const dataLength = pcmData.length;
    const header = Buffer.alloc(44);

    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataLength, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(this.CHANNELS, 22);
    header.writeUInt32LE(this.SAMPLE_RATE, 24);
    header.writeUInt32LE(this.SAMPLE_RATE * this.CHANNELS * this.BYTES_PER_SAMPLE, 28);
    header.writeUInt16LE(this.CHANNELS * this.BYTES_PER_SAMPLE, 32);
    header.writeUInt16LE(this.BYTES_PER_SAMPLE * 8, 34);
    header.write('data', 36);
    header.writeUInt32LE(dataLength, 40);

    return Buffer.concat([header, pcmData]);
  }

  private pcmDurationMs(buffer: Buffer): number {
    const samples = buffer.length / this.BYTES_PER_SAMPLE;
    return (samples / this.SAMPLE_RATE) * 1000;
  }

  private msToBytes(ms: number): number {
    return Math.floor((ms / 1000) * this.SAMPLE_RATE * this.BYTES_PER_SAMPLE);
  }
}
