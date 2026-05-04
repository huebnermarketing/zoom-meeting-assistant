/**
 * Audio IPC Handlers — manage audio capture lifecycle from renderer requests
 */

import { ipcMain, BrowserWindow } from 'electron';
import { AudioCaptureService } from '../services/audio-capture';
import type { CaptureConfig } from '../../src/types';

let audioService: AudioCaptureService | null = null;
let volumeThrottleTimer: NodeJS.Timeout | null = null;

export function registerAudioHandlers(mainWindow: BrowserWindow): void {
  // ── Get available audio devices ────────────────────────────
  ipcMain.handle('audio:get-devices', async () => {
    const service = new AudioCaptureService();
    return service.getDevices();
  });

  // ── Start audio capture ────────────────────────────────────
  ipcMain.handle('audio:start-capture', async (_event, config: CaptureConfig) => {
    if (audioService?.isRunning) {
      throw new Error('Audio capture already running');
    }

    audioService = new AudioCaptureService();

    // Forward volume levels to renderer (throttled to ~10fps for smooth meters)
    let lastVolume = 0;
    audioService.on('volumeLevel', (rms: number) => {
      lastVolume = rms;
    });

    volumeThrottleTimer = setInterval(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('audio:volume-level', { client: lastVolume });
      }
    }, 100); // 10fps

    audioService.on('error', (err: Error) => {
      console.error('[Audio] Capture error:', err.message);
      // Don't crash — just log it. The UI will show the error via status bar.
    });

    audioService.start(config.systemAudioDeviceId);
  });

  // ── Stop audio capture ─────────────────────────────────────
  ipcMain.handle('audio:stop-capture', async () => {
    if (volumeThrottleTimer) {
      clearInterval(volumeThrottleTimer);
      volumeThrottleTimer = null;
    }
    audioService?.stop();
    audioService = null;
  });
}

/**
 * Expose the audio service for other handlers (transcription needs it)
 */
export function getAudioService(): AudioCaptureService | null {
  return audioService;
}
