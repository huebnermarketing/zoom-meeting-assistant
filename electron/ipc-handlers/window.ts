/**
 * Window IPC Handlers — control sidebar positioning, opacity, and behavior
 */

import { ipcMain, BrowserWindow, screen } from 'electron';
import { getSettings, updateSettings } from './store';

export function registerWindowHandlers(mainWindow: BrowserWindow): void {

  // ── Set sidebar opacity ────────────────────────────────────
  ipcMain.handle('window:set-opacity', async (_event, value: number) => {
    const clamped = Math.max(0.3, Math.min(1.0, value)); // 30% min, 100% max
    mainWindow.setOpacity(clamped);
    updateSettings({ opacity: clamped });
  });

  // ── Snap sidebar to left or right ──────────────────────────
  ipcMain.handle('window:set-side', async (_event, side: 'left' | 'right') => {
    const { width: screenW } = screen.getPrimaryDisplay().workAreaSize;
    const bounds = mainWindow.getBounds();
    const x = side === 'left' ? 0 : screenW - bounds.width;
    mainWindow.setPosition(x, 0);
    updateSettings({ sidebarSide: side });
  });

  // ── Set sidebar width ──────────────────────────────────────
  ipcMain.handle('window:set-width', async (_event, px: number) => {
    const clamped = Math.max(320, Math.min(600, px));
    const bounds = mainWindow.getBounds();
    const settings = getSettings();

    // If snapped to right, adjust x position to keep right edge anchored
    if (settings.sidebarSide === 'right') {
      const { width: screenW } = screen.getPrimaryDisplay().workAreaSize;
      mainWindow.setBounds({
        x: screenW - clamped,
        y: bounds.y,
        width: clamped,
        height: bounds.height,
      });
    } else {
      mainWindow.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: clamped,
        height: bounds.height,
      });
    }

    updateSettings({ sidebarWidth: clamped });
  });

  // ── Minimize to tray ───────────────────────────────────────
  ipcMain.handle('window:minimize', async () => {
    mainWindow.minimize();
  });
}
