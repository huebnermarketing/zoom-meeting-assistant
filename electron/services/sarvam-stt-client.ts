/**
 * SarvamSTTClient — Real-time streaming transcription via Sarvam AI WebSocket
 *
 * Uses Sarvam's built-in VAD (Voice Activity Detection):
 *   - START_SPEECH → speaker started talking
 *   - END_SPEECH   → speaker stopped talking
 *
 * Buffers all transcript chunks while speaker is talking.
 * When END_SPEECH fires → combines all chunks → emits one full utterance.
 */

import WebSocket from 'ws';
import { EventEmitter } from 'events';
import type { TranscriptEntry } from '../../src/types';

interface SarvamConfig {
  apiKey: string;
  language?: string;
  model?: string;
  mode?: string;
}

export class SarvamSTTClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private entryCounter = 0;
  private config: SarvamConfig;
  private isConnected = false;

  // Buffer chunks while speaker is talking
  private pendingChunks: string[] = [];
  private isSpeaking = false;

  constructor(config: SarvamConfig) {
    super();
    this.config = config;
  }

  async start(): Promise<void> {
    const params = new URLSearchParams({
      'language-code': this.config.language ?? 'en-IN',
      'model': this.config.model ?? 'saaras:v3',
      'mode': this.config.mode ?? 'transcribe',
      'sample_rate': '16000',
      'input_audio_codec': 'pcm_s16le',
      // Enable VAD signals — Sarvam tells us when speaker starts/stops
      'vad_signals': 'true',
      'high_vad_sensitivity': 'true',
    });

    const url = `wss://api.sarvam.ai/speech-to-text/ws?${params.toString()}`;
    console.log('[SarvamSTT] Connecting with VAD enabled...');

    return new Promise<void>((resolve, reject) => {
      this.ws = new WebSocket(url, {
        headers: {
          'Api-Subscription-Key': this.config.apiKey,
        },
      });

      this.ws.on('open', () => {
        console.log('[SarvamSTT] Connected (VAD enabled)');
        this.isConnected = true;
        resolve();
      });

      this.ws.on('message', (data: WebSocket.Data) => {
        try {
          const msg = JSON.parse(data.toString());
          this.handleMessage(msg);
        } catch (_) {}
      });

      this.ws.on('error', (err: Error) => {
        console.error('[SarvamSTT] Error:', err.message);
        if (!this.isConnected) reject(err);
        this.emit('error', err);
      });

      this.ws.on('close', (code: number) => {
        console.log(`[SarvamSTT] Closed: code=${code}`);
        this.isConnected = false;
        this.ws = null;
      });
    });
  }

  private handleMessage(msg: any): void {
    const type = msg.type;

    if (type === 'data') {
      const transcript = msg.data?.transcript?.trim();
      if (!transcript || transcript.length === 0) return;

      // Buffer the chunk
      this.pendingChunks.push(transcript);
      console.log(`[SarvamSTT] Chunk: "${transcript}" (buffered: ${this.pendingChunks.length})`);

      // Show each chunk live in the UI as interim text
      this.emit('interim', {
        id: `sarvam-interim-${Date.now()}`,
        speaker: 'other',
        speakerName: 'Participant',
        text: this.pendingChunks.join(' '),
        timestamp: Date.now(),
        isFinal: false,
        confidence: msg.data?.language_probability ?? 1.0,
      } as TranscriptEntry);

    } else if (type === 'events') {
      const signal = msg.data?.signal_type;

      if (signal === 'START_SPEECH') {
        console.log('[SarvamSTT] >>> Speaker started talking');
        this.isSpeaking = true;

        // Show listening indicator
        this.emit('interim', {
          id: `sarvam-interim-${Date.now()}`,
          speaker: 'other',
        speakerName: 'Participant',
          text: '...',
          timestamp: Date.now(),
          isFinal: false,
          confidence: 0,
        } as TranscriptEntry);

      } else if (signal === 'END_SPEECH') {
        console.log('[SarvamSTT] <<< Speaker stopped talking');
        this.isSpeaking = false;

        // Flush all buffered chunks as one complete utterance
        this.flushBuffer();
      }

    } else if (type === 'error') {
      console.error('[SarvamSTT] API error:', msg.data?.error, msg.data?.code);
      this.emit('error', new Error(msg.data?.error || 'Sarvam error'));
    }
  }

  /**
   * Combine all buffered chunks into one utterance and emit it
   */
  private flushBuffer(): void {
    if (this.pendingChunks.length === 0) return;

    const fullText = this.pendingChunks.join(' ').trim();
    this.pendingChunks = [];

    if (fullText.length === 0) return;

    this.entryCounter++;
    console.log(`[SarvamSTT] Full utterance #${this.entryCounter}: "${fullText}"`);

    this.emit('transcript', {
      id: `sarvam-${this.entryCounter}-${Date.now()}`,
      speaker: 'other',
      speakerName: 'Participant',
      text: fullText,
      timestamp: Date.now(),
      isFinal: true,
      confidence: 1.0,
    } as TranscriptEntry);
  }

  feedAudio(pcmBuffer: Buffer): void {
    if (!this.ws || !this.isConnected || this.ws.readyState !== WebSocket.OPEN) return;

    this.ws.send(JSON.stringify({
      audio: {
        data: pcmBuffer.toString('base64'),
        sample_rate: '16000',
        encoding: 'audio/wav',
      },
    }));
  }

  flush(): void {
    if (this.ws && this.isConnected && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'flush' }));
    }
    // Also flush any pending chunks
    this.flushBuffer();
  }

  async stop(): Promise<void> {
    console.log('[SarvamSTT] Stopping...');
    this.flush();
    await new Promise((r) => setTimeout(r, 300));
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
  }
}
