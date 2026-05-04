/**
 * Windows Audio Capture — System Audio via WASAPI Loopback
 *
 * Windows natively supports capturing audio output via WASAPI loopback.
 * We use ffmpeg with the `dshow` input format to capture the system's
 * default audio output device in loopback mode.
 */

import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { getFFmpegPath } from '../services/ffmpeg-path';

export class WindowsAudioCapture extends EventEmitter {
  private ffmpegProcess: ChildProcess | null = null;

  constructor(private deviceName: string = 'default') {
    super();
  }

  /**
   * List available audio devices on Windows via ffmpeg/dshow
   */
  static async listDevices(): Promise<string[]> {
    const ffmpegBin = getFFmpegPath();
    console.log('[WinAudio] Listing devices with:', ffmpegBin);

    return new Promise((resolve) => {
      let proc: ChildProcess;
      try {
        proc = spawn(ffmpegBin, [
          '-f', 'dshow',
          '-list_devices', 'true',
          '-i', 'dummy',
        ]);
      } catch (err) {
        console.error('[WinAudio] Failed to spawn ffmpeg:', err);
        resolve([]);
        return;
      }

      let stderr = '';
      proc.stderr?.on('data', (chunk) => { stderr += chunk.toString(); });

      proc.on('error', (err) => {
        console.error('[WinAudio] ffmpeg process error:', err.message);
        resolve([]);
      });

      proc.on('close', () => {
        const devices: string[] = [];
        const lines = stderr.split('\n');
        let inAudioSection = false;
        for (const line of lines) {
          if (line.includes('DirectShow audio devices')) {
            inAudioSection = true;
            continue;
          }
          if (inAudioSection && line.includes('DirectShow video devices')) {
            break;
          }
          if (inAudioSection) {
            const match = line.match(/"(.+?)"/);
            if (match) {
              devices.push(match[1]);
            }
          }
        }
        console.log(`[WinAudio] Found ${devices.length} devices:`, devices);
        resolve(devices);
      });
    });
  }

  /**
   * Start capturing system audio via WASAPI loopback
   */
  start(): void {
    if (this.ffmpegProcess) {
      throw new Error('Capture already running');
    }

    const ffmpegBin = getFFmpegPath();
    const inputDevice = this.deviceName === 'default'
      ? 'audio=virtual-audio-capturer'
      : `audio=${this.deviceName}`;

    console.log(`[WinAudio] Starting capture: ${inputDevice}`);

    this.ffmpegProcess = spawn(ffmpegBin, [
      '-f', 'dshow',
      '-audio_buffer_size', '50',
      '-i', inputDevice,
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      '-f', 's16le',
      '-loglevel', 'error',
      'pipe:1',
    ]);

    this.ffmpegProcess.stdout?.on('data', (chunk: Buffer) => {
      this.emit('data', chunk);
      this.computeRMS(chunk);
    });

    this.ffmpegProcess.stderr?.on('data', (data) => {
      const msg = data.toString();
      console.error('[WinAudio] ffmpeg stderr:', msg);
      if (msg.includes('error') || msg.includes('Error')) {
        this.emit('error', new Error(`ffmpeg: ${msg}`));
      }
    });

    this.ffmpegProcess.on('error', (err) => {
      console.error('[WinAudio] ffmpeg process error:', err.message);
      this.emit('error', err);
      this.ffmpegProcess = null;
    });

    this.ffmpegProcess.on('close', (code) => {
      console.log(`[WinAudio] ffmpeg exited with code ${code}`);
      if (code !== 0 && code !== null) {
        this.emit('error', new Error(`ffmpeg exited with code ${code}`));
      }
      this.ffmpegProcess = null;
    });
  }

  stop(): void {
    if (this.ffmpegProcess) {
      console.log('[WinAudio] Stopping capture');
      this.ffmpegProcess.kill('SIGTERM');
      this.ffmpegProcess = null;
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
