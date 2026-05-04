/**
 * DeepgramSTTClient — Real-time streaming transcription with speaker diarization
 *
 * Deepgram's `diarize=true` assigns a speaker index (0, 1, 2...) to each
 * utterance. Since System Audio (ScreenCaptureKit) captures ALL audio from
 * the Zoom call — both the local user and remote participants — we label
 * each unique speaker as "Speaker 1", "Speaker 2", etc.
 *
 * All speakers are treated as "other" (participant) because the copilot's
 * job is to generate response suggestions for the local user. The transcript
 * shows what everyone is saying so the AI can craft relevant suggestions.
 */

import WebSocket from 'ws';
import { EventEmitter } from 'events';
import type { TranscriptEntry } from '../../src/types';

interface DeepgramConfig {
  apiKey: string;
  language?: string;
  model?: string;
  /** Local user's display name from Settings (informational only) */
  localUserName?: string | null;
}

export class DeepgramSTTClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private entryCounter = 0;
  private config: DeepgramConfig;
  private keepAliveInterval: NodeJS.Timeout | null = null;
  private isConnected = false;

  /**
   * Maps Deepgram speaker index → display name.
   * All speakers are labeled as "other" (participants).
   * Deepgram only provides numeric speaker IDs — it cannot identify
   * real names, so we assign sequential labels.
   */
  private speakerMap: Map<number, { name: string; role: 'me' | 'other' }> = new Map();
  private speakerCounter = 0;

  constructor(config: DeepgramConfig) {
    super();
    this.config = config;
  }

  /**
   * Resolve a Deepgram speaker index to a name + role.
   * Every unique speaker gets "Speaker 1", "Speaker 2", etc.
   * All are "other" — the copilot generates suggestions for YOU to say.
   */
  private resolveSpeaker(speakerIndex: number | undefined): { name: string; role: 'me' | 'other' } {
    // No diarization data — treat as unknown participant
    if (speakerIndex === undefined || speakerIndex === null) {
      return { name: 'Participant', role: 'other' };
    }

    // Already mapped — return cached
    const existing = this.speakerMap.get(speakerIndex);
    if (existing) return existing;

    // New speaker — assign sequential label, always "other"
    this.speakerCounter++;
    const name = `Speaker ${this.speakerCounter}`;
    const entry = { name, role: 'other' as const };
    this.speakerMap.set(speakerIndex, entry);
    console.log(`[DeepgramSTT] New speaker detected: index=${speakerIndex} → "${name}"`);
    return entry;
  }

  async start(): Promise<void> {
    const params = new URLSearchParams({
      model: this.config.model ?? 'nova-3',
      language: this.config.language ?? 'en',
      punctuate: 'true',
      smart_format: 'true',
      interim_results: 'true',
      utterance_end_ms: '1500',
      endpointing: '500',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      filler_words: 'false',
      profanity_filter: 'false',
      // Speaker diarization — identifies who is speaking
      diarize: 'true',
    });

    const url = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
    console.log('[DeepgramSTT] Connecting (diarization enabled)...');

    return new Promise<void>((resolve, reject) => {
      this.ws = new WebSocket(url, {
        headers: { Authorization: `Token ${this.config.apiKey}` },
      });

      this.ws.on('open', () => {
        console.log('[DeepgramSTT] Connected');
        this.isConnected = true;
        this.keepAliveInterval = setInterval(() => {
          if (this.ws && this.isConnected) {
            try { this.ws.send(JSON.stringify({ type: 'KeepAlive' })); } catch (_) {}
          }
        }, 8000);
        resolve();
      });

      this.ws.on('message', (data: WebSocket.Data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type !== 'Results') return;

          const alt = msg.channel?.alternatives?.[0];
          const text = alt?.transcript?.trim();
          if (!text) return;

          const isFinal = msg.is_final === true;
          const confidence = alt?.confidence ?? 0;

          // Extract speaker index from diarization
          // Deepgram puts speaker info in words array
          const words = alt?.words ?? [];
          const speakerIndex = words.length > 0 ? words[0]?.speaker : undefined;
          const { name: speakerName, role: speakerRole } = this.resolveSpeaker(speakerIndex);

          if (isFinal && text.length > 0) {
            this.entryCounter++;
            console.log(`[DeepgramSTT] #${this.entryCounter} [${speakerRole}/${speakerName}]: "${text}"`);

            this.emit('transcript', {
              id: `dg-${this.entryCounter}-${Date.now()}`,
              speaker: speakerRole,
              speakerName,
              text,
              timestamp: Date.now(),
              isFinal: true,
              confidence,
            } as TranscriptEntry);

          } else if (!isFinal && text.length > 0) {
            this.emit('interim', {
              id: `dg-interim-${Date.now()}`,
              speaker: speakerRole,
              speakerName,
              text,
              timestamp: Date.now(),
              isFinal: false,
              confidence,
            } as TranscriptEntry);
          }
        } catch (_) {}
      });

      this.ws.on('unexpected-response', (_req: any, res: any) => {
        let body = '';
        res.on('data', (chunk: Buffer) => { body += chunk.toString(); });
        res.on('end', () => {
          console.error(`[DeepgramSTT] HTTP ${res.statusCode}: ${body}`);
          reject(new Error(`Deepgram error (${res.statusCode}): ${body}`));
        });
      });

      this.ws.on('error', (err: Error) => {
        console.error('[DeepgramSTT] Error:', err.message);
        if (!this.isConnected) reject(err);
      });

      this.ws.on('close', () => {
        this.isConnected = false;
        this.cleanup();
      });
    });
  }

  feedAudio(pcmBuffer: Buffer): void {
    if (this.ws && this.isConnected && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(pcmBuffer);
    }
  }

  async stop(): Promise<void> {
    if (this.ws && this.isConnected) {
      try {
        this.ws.send(JSON.stringify({ type: 'CloseStream' }));
        await new Promise((r) => setTimeout(r, 300));
        this.ws.close();
      } catch (_) {}
    }
    this.cleanup();
  }

  private cleanup(): void {
    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }
    this.isConnected = false;
    this.ws = null;
  }
}
