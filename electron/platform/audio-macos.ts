/**
 * macOS Audio Capture — System Audio via BlackHole virtual audio driver
 *
 * Uses ffmpeg with avfoundation. Device names are mapped to indices
 * because avfoundation requires numeric device indices, not names.
 */

import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { getFFmpegPath } from '../services/ffmpeg-path';

interface DeviceEntry {
  index: number;
  name: string;
}

export class MacAudioCapture extends EventEmitter {
  private ffmpegProcess: ChildProcess | null = null;
  private volumeInterval: NodeJS.Timeout | null = null;
  private deviceIndex: string;

  constructor(deviceId: string) {
    super();
    // deviceId is "index:name" format from listDevices
    this.deviceIndex = deviceId.split(':')[0] || '0';
  }

  /**
   * List available audio input devices using ffmpeg.
   * Returns device IDs in "index:name" format.
   */
  static async listDevices(): Promise<string[]> {
    const ffmpegBin = getFFmpegPath();
    console.log('[MacAudio] Listing devices with:', ffmpegBin);

    return new Promise((resolve) => {
      let proc: ChildProcess;
      try {
        proc = spawn(ffmpegBin, [
          '-f', 'avfoundation',
          '-list_devices', 'true',
          '-i', '',
        ]);
      } catch (err) {
        console.error('[MacAudio] Failed to spawn ffmpeg:', err);
        resolve([]);
        return;
      }

      let stderr = '';
      proc.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });

      proc.on('error', (err) => {
        console.error('[MacAudio] ffmpeg process error:', err.message);
        resolve([]);
      });

      proc.on('close', () => {
        const devices: DeviceEntry[] = [];
        const lines = stderr.split('\n');
        let inAudioSection = false;

        for (const line of lines) {
          if (line.includes('AVFoundation audio devices:')) {
            inAudioSection = true;
            continue;
          }
          if (inAudioSection && line.includes('AVFoundation video devices:')) {
            break;
          }
          if (inAudioSection) {
            // Match patterns like: [AVFoundation indev @ 0x...] [0] Built-in Microphone
            const match = line.match(/\[(\d+)]\s+(.+)/);
            if (match) {
              devices.push({
                index: parseInt(match[1], 10),
                name: match[2].trim(),
              });
            }
          }
        }

        console.log(`[MacAudio] Found ${devices.length} devices:`, devices.map(d => `[${d.index}] ${d.name}`));

        // Return as "index:name" so we can split later
        resolve(devices.map(d => `${d.index}:${d.name}`));
      });
    });
  }

  /**
   * Start capturing audio.
   * avfoundation uses ":INDEX" format for audio-only capture.
   */
  start(): void {
    if (this.ffmpegProcess) {
      throw new Error('Capture already running');
    }

    const ffmpegBin = getFFmpegPath();
    console.log(`[MacAudio] Starting capture from device index: ${this.deviceIndex}`);

    // avfoundation input format: ":audio_device_index" (colon prefix = audio only)
    this.ffmpegProcess = spawn(ffmpegBin, [
      '-f', 'avfoundation',
      '-i', `:${this.deviceIndex}`,
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      '-f', 's16le',
      '-loglevel', 'warning',
      'pipe:1',
    ]);

    this.ffmpegProcess.stdout?.on('data', (chunk: Buffer) => {
      this.emit('data', chunk);
      this.computeRMS(chunk);
    });

    this.ffmpegProcess.stderr?.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg) {
        console.warn('[MacAudio] ffmpeg:', msg);
      }
    });

    this.ffmpegProcess.on('error', (err) => {
      console.error('[MacAudio] ffmpeg process error:', err.message);
      this.emit('error', err);
      this.ffmpegProcess = null;
    });

    this.ffmpegProcess.on('close', (code) => {
      console.log(`[MacAudio] ffmpeg exited with code ${code}`);
      if (code !== 0 && code !== null && this.ffmpegProcess) {
        this.emit('error', new Error(`ffmpeg exited with code ${code}`));
      }
      this.ffmpegProcess = null;
    });
  }

  stop(): void {
    if (this.ffmpegProcess) {
      console.log('[MacAudio] Stopping capture');
      const proc = this.ffmpegProcess;
      this.ffmpegProcess = null; // Clear first to prevent error emit on close
      proc.kill('SIGTERM');
    }
    if (this.volumeInterval) {
      clearInterval(this.volumeInterval);
      this.volumeInterval = null;
    }
  }

  private computeRMS(buffer: Buffer): void {
    let sumSquares = 0;
    const samples = buffer.length / 2;
    for (let i = 0; i < buffer.length; i += 2) {
      const sample = buffer.readInt16LE(i) / 32768;
      sumSquares += sample * sample;
    }
    const rms = Math.sqrt(sumSquares / samples);
    this.emit('volumeLevel', Math.min(1, rms * 3));
  }

  get isRunning(): boolean {
    return this.ffmpegProcess !== null;
  }
}
