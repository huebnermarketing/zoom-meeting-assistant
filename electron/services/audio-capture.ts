/**
 * AudioCaptureService — Platform-agnostic audio capture manager
 *
 * macOS:   ScreenCaptureKit (system audio, no drivers needed)
 * Windows: WASAPI loopback via ffmpeg/dshow
 *
 * All audio stays in the main process — only transcript text crosses IPC.
 */

import { EventEmitter } from 'events';
import type { AudioDeviceInfo } from '../../src/types';

let ScreenCaptureAudio: typeof import('../platform/audio-screencapture').ScreenCaptureAudio;
let MacAudioCapture: typeof import('../platform/audio-macos').MacAudioCapture;
let WindowsAudioCapture: typeof import('../platform/audio-windows').WindowsAudioCapture;

async function loadPlatformModules() {
  if (process.platform === 'darwin') {
    if (!ScreenCaptureAudio) {
      try {
        const mod = await import('../platform/audio-screencapture');
        ScreenCaptureAudio = mod.ScreenCaptureAudio;
        console.log('[AudioCapture] ScreenCaptureKit module loaded');
      } catch (err) {
        console.error('[AudioCapture] Failed to load ScreenCaptureKit module:', err);
      }
    }
    if (!MacAudioCapture) {
      try {
        const mod = await import('../platform/audio-macos');
        MacAudioCapture = mod.MacAudioCapture;
        console.log('[AudioCapture] MacAudio (ffmpeg) module loaded');
      } catch (err) {
        console.error('[AudioCapture] Failed to load MacAudio module:', err);
      }
    }
  } else if (process.platform === 'win32' && !WindowsAudioCapture) {
    try {
      const mod = await import('../platform/audio-windows');
      WindowsAudioCapture = mod.WindowsAudioCapture;
    } catch (err) {
      console.error('[AudioCapture] Failed to load Windows module:', err);
    }
  }
}

loadPlatformModules().catch((err) => console.error('[AudioCapture] Module load error:', err));

export class AudioCaptureService extends EventEmitter {
  private captureInstance: EventEmitter | null = null;

  /**
   * Enumerate available audio devices.
   * On macOS, includes both ScreenCaptureKit (system audio) and microphones.
   */
  async getDevices(): Promise<AudioDeviceInfo[]> {
    await loadPlatformModules();
    const devices: AudioDeviceInfo[] = [];

    try {
      if (process.platform === 'darwin') {
        // Zoom Captions — best option, uses Zoom's own transcription
        devices.push({
          id: 'zoom-captions',
          name: 'Zoom Captions (best accuracy, no audio needed)',
          kind: 'audioinput',
          isDefault: true,
        });

        // Add ScreenCaptureKit as secondary option (system audio)
        if (ScreenCaptureAudio) {
          devices.push({
            id: 'screencapturekit',
            name: 'System Audio (captures all system audio)',
            kind: 'audioinput',
            isDefault: true,
          });
        }

        // Also list microphone devices via ffmpeg as fallback options
        if (MacAudioCapture) {
          const rawDevices = await MacAudioCapture.listDevices();
          for (const raw of rawDevices) {
            const colonIdx = raw.indexOf(':');
            const displayName = colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw;
            devices.push({
              id: `mic:${raw}`,
              name: `🎤 ${displayName} (microphone)`,
              kind: 'audioinput',
              isDefault: false,
            });
          }
        }
      }

      if (process.platform === 'win32') {
        // Zoom Captions — uses Zoom's own transcription via UI Automation (UIA)
        devices.push({
          id: 'zoom-captions',
          name: 'Zoom Captions (best accuracy, no audio needed)',
          kind: 'audioinput',
          isDefault: true,
        });

        // Then list system audio devices (WASAPI loopback/microphone)
        if (WindowsAudioCapture) {
          const names = await WindowsAudioCapture.listDevices();
          names.forEach((name, i) => {
            devices.push({
              id: name,
              name,
              kind: 'audioinput',
              isDefault: false,
            });
          });
        }
      }
    } catch (err) {
      console.error('[AudioCapture] Failed to enumerate devices:', err);
    }

    return devices;
  }

  /**
   * Start capturing audio from the specified device.
   * If deviceId is 'screencapturekit', uses ScreenCaptureKit.
   * If deviceId starts with 'mic:', uses ffmpeg microphone capture.
   */
  start(deviceId: string): void {
    if (this.captureInstance) {
      throw new Error('Capture already running — call stop() first');
    }

    console.log(`[AudioCapture] Starting capture: deviceId=${deviceId}`);

    if (process.platform === 'darwin') {
      if (deviceId === 'screencapturekit' && ScreenCaptureAudio) {
        // System audio via ScreenCaptureKit — captures what the client says
        const capture = new ScreenCaptureAudio();
        this.wireEvents(capture);
        capture.start();
        this.captureInstance = capture;
        console.log('[AudioCapture] Using ScreenCaptureKit (system audio)');

      } else if (deviceId.startsWith('mic:') && MacAudioCapture) {
        // Microphone fallback
        const realId = deviceId.slice(4); // Remove 'mic:' prefix
        const capture = new MacAudioCapture(realId);
        this.wireEvents(capture);
        capture.start();
        this.captureInstance = capture;
        console.log('[AudioCapture] Using microphone via ffmpeg');

      } else {
        throw new Error(`Unknown device: ${deviceId}`);
      }

    } else if (process.platform === 'win32' && WindowsAudioCapture) {
      const capture = new WindowsAudioCapture(deviceId);
      this.wireEvents(capture);
      capture.start();
      this.captureInstance = capture;

    } else {
      throw new Error(`Unsupported platform: ${process.platform}`);
    }
  }

  stop(): void {
    if (this.captureInstance) {
      (this.captureInstance as any).stop?.();
      this.captureInstance.removeAllListeners();
      this.captureInstance = null;
    }
  }

  get isRunning(): boolean {
    return this.captureInstance !== null;
  }

  private wireEvents(capture: EventEmitter): void {
    capture.on('data', (buffer: Buffer) => this.emit('data', buffer));
    capture.on('volumeLevel', (rms: number) => this.emit('volumeLevel', rms));
    capture.on('error', (err: Error) => this.emit('error', err));
  }
}
