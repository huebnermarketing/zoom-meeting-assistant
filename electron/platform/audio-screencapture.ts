/**
 * macOS Audio Capture via ScreenCaptureKit (macOS 13+)
 *
 * Zero-install system audio capture. No BlackHole, no virtual drivers.
 * Uses a compiled Swift binary that leverages Apple's ScreenCaptureKit API.
 *
 * The Swift binary outputs raw 16-bit PCM (16kHz mono) to stdout,
 * which we read as a Node.js child process stream.
 *
 * Only requires "Screen Recording" permission (prompted automatically).
 */

import { spawn, ChildProcess } from 'child_process';
import { EventEmitter } from 'events';
import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function getBinaryPath(): string {
  // __dirname is dist-electron/ in dev, or resources/app.asar/dist-electron/ in prod
  // The project root is one level up from dist-electron/
  const projectRoot = join(__dirname, '..');

  const candidates = [
    // Development: dist-electron/../native/screencapture/capture
    join(projectRoot, 'native', 'screencapture', 'capture'),
    // Production (asar unpacked)
    join(process.resourcesPath ?? '', 'app.asar.unpacked', 'native', 'screencapture', 'capture'),
    // Production (not in asar)
    join(process.resourcesPath ?? '', 'native', 'screencapture', 'capture'),
  ];

  console.log('[SCCapture] Searching for binary in:', candidates);

  for (const p of candidates) {
    if (existsSync(p)) {
      console.log('[SCCapture] Found binary at:', p);
      return p;
    }
  }

  throw new Error('ScreenCaptureKit binary not found. Searched: ' + candidates.join(', '));
}

export class ScreenCaptureAudio extends EventEmitter {
  private process: ChildProcess | null = null;

  constructor() {
    super();
  }

  /**
   * List available audio sources (running apps).
   * Returns app names — but for system audio capture, we capture ALL audio.
   */
  static async listDevices(): Promise<string[]> {
    // ScreenCaptureKit captures ALL system audio, so we return a single "device"
    return ['System Audio (ScreenCaptureKit)'];
  }

  /**
   * Start capturing system audio.
   * Spawns the Swift binary which outputs PCM to stdout.
   */
  start(): void {
    if (this.process) {
      throw new Error('Capture already running');
    }

    const binaryPath = getBinaryPath();
    console.log(`[SCCapture] Starting capture with binary: ${binaryPath}`);

    this.process = spawn(binaryPath, ['--capture'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // Read PCM data from stdout
    this.process.stdout?.on('data', (chunk: Buffer) => {
      this.emit('data', chunk);
      this.computeRMS(chunk);
    });

    // Log stderr messages
    this.process.stderr?.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg) {
        console.log('[SCCapture]', msg);
      }
    });

    this.process.on('error', (err) => {
      console.error('[SCCapture] Process error:', err.message);
      this.emit('error', err);
      this.process = null;
    });

    this.process.on('close', (code) => {
      console.log(`[SCCapture] Process exited with code ${code}`);
      if (code !== 0 && code !== null && this.process) {
        this.emit('error', new Error(`ScreenCaptureKit exited with code ${code}`));
      }
      this.process = null;
    });
  }

  stop(): void {
    if (this.process) {
      console.log('[SCCapture] Stopping capture');
      const proc = this.process;
      this.process = null;
      proc.kill('SIGTERM');
    }
  }

  private computeRMS(buffer: Buffer): void {
    let sumSquares = 0;
    const samples = buffer.length / 2;
    if (samples === 0) return;

    for (let i = 0; i < buffer.length; i += 2) {
      if (i + 1 < buffer.length) {
        const sample = buffer.readInt16LE(i) / 32768;
        sumSquares += sample * sample;
      }
    }
    const rms = Math.sqrt(sumSquares / samples);
    this.emit('volumeLevel', Math.min(1, rms * 3));
  }

  get isRunning(): boolean {
    return this.process !== null;
  }
}
