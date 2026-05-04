import { config as dotenvConfig } from 'dotenv';
dotenvConfig(); // Load .env before anything else

import { app, BrowserWindow, screen, Tray, Menu, nativeImage, systemPreferences } from 'electron';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// ESM polyfill for __dirname (not available in .mjs files)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
import { registerAudioHandlers } from './ipc-handlers/audio';
import { registerTranscriptionHandlers } from './ipc-handlers/transcription';
import { registerSuggestionHandlers } from './ipc-handlers/ai-suggestions';
import { registerWindowHandlers } from './ipc-handlers/window';
import { registerStoreHandlers, getSettings } from './ipc-handlers/store';
import { setSuggestionTemperature } from './services/suggestion-engine';
import { wipeConversationMemory } from './ipc-handlers/transcription';
// ScreenCaptureKit replaces BlackHole — no setup wizard needed

// ─── Logging Helper ──────────────────────────────────────────────

function log(tag: string, ...args: unknown[]): void {
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`[${ts}][${tag}]`, ...args);
}

// Catch any unhandled errors at the process level
process.on('uncaughtException', (err) => {
  log('FATAL', 'Uncaught exception:', err.message, err.stack);
});

process.on('unhandledRejection', (reason) => {
  log('FATAL', 'Unhandled rejection:', reason);
});

log('Boot', `Platform: ${process.platform}, Arch: ${process.arch}, Electron: ${process.versions.electron}, Node: ${process.versions.node}`);
log('Boot', `__dirname: ${__dirname}`);
log('Boot', `VITE_DEV_SERVER_URL: ${process.env.VITE_DEV_SERVER_URL ?? '(not set)'}`);

// ─── Globals ─────────────────────────────────────────────────────

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

// ─── Single Instance Lock ────────────────────────────────────────

const gotLock = app.requestSingleInstanceLock();
log('Boot', `Single instance lock acquired: ${gotLock}`);

if (!gotLock) {
  log('Boot', 'Another instance is running — quitting');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('App', 'Second instance detected — focusing existing window');
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// ─── Create Sidebar Window ──────────────────────────────────────

function createSidebarWindow(): BrowserWindow {
  log('Window', 'Creating sidebar window...');

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenW, height: screenH } = primaryDisplay.workAreaSize;
  log('Window', `Screen size: ${screenW}x${screenH}`);

  let settings;
  try {
    settings = getSettings();
    log('Window', `Settings loaded: width=${settings.sidebarWidth}, opacity=${settings.opacity}`);
  } catch (err) {
    log('Window', 'Failed to load settings, using defaults:', err);
    settings = { sidebarSide: 'right' as const, sidebarWidth: 400, opacity: 1.0 };
  }

  // Sidebar always opens pinned to the right side of the screen.
  const sidebarWidth = settings.sidebarWidth || 400;
  const x = screenW - sidebarWidth;
  log('Window', `Position: x=${x}, y=0, width=${sidebarWidth}, height=${screenH}`);

  const preloadPath = join(__dirname, 'preload.cjs');
  log('Window', `Preload path: ${preloadPath}`);

  const win = new BrowserWindow({
    width: sidebarWidth,
    height: screenH,
    x,
    y: 0,
    frame: false,
    transparent: false,
    backgroundColor: '#1a1a2e',
    alwaysOnTop: true,
    resizable: true,
    minimizable: true,
    skipTaskbar: false,
    hasShadow: true,
    minWidth: 320,
    maxWidth: 600,
    ...(process.platform === 'darwin' && { vibrancy: 'sidebar' as const }),
    ...(process.platform === 'win32' && { backgroundMaterial: 'mica' as const }),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  log('Window', 'BrowserWindow created');

  win.setAlwaysOnTop(true, 'floating');
  win.show();
  win.focus();

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  if (settings.opacity < 1) {
    win.setOpacity(settings.opacity);
  }

  // Load the React app
  if (process.env.VITE_DEV_SERVER_URL) {
    log('Window', `Loading dev URL: ${process.env.VITE_DEV_SERVER_URL}`);
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    const filePath = join(__dirname, '../dist/index.html');
    log('Window', `Loading file: ${filePath}`);
    win.loadFile(filePath);
  }

  // Log when the page finishes loading
  win.webContents.on('did-finish-load', () => {
    log('Window', 'Page finished loading');
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    log('Window', `Page FAILED to load: code=${errorCode}, desc=${errorDescription}`);
  });

  // Log renderer console messages in main process
  win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const levels = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
    log('Renderer', `[${levels[level] || level}] ${message} (${sourceId}:${line})`);
  });

  // Open DevTools in development for debugging
  if (process.env.VITE_DEV_SERVER_URL) {
    win.webContents.openDevTools({ mode: 'detach' });
    log('Window', 'DevTools opened (detached)');
  }

  return win;
}

// ─── System Tray ─────────────────────────────────────────────────

function createTray(): Tray | null {
  log('Tray', 'Creating system tray...');

  try {
    const iconPath = join(__dirname, '../build/tray-icon.png');
    log('Tray', `Icon path: ${iconPath}`);

    let icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) {
      log('Tray', 'Icon file not found — using fallback empty icon');
      // Create a minimal 16x16 transparent icon
      icon = nativeImage.createEmpty();
    }

    if (icon.isEmpty()) {
      log('Tray', 'Skipping tray — no valid icon available');
      return null;
    }

    icon = icon.resize({ width: 16, height: 16 });
    const newTray = new Tray(icon);

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Sidebar',
        click: () => {
          mainWindow?.show();
          mainWindow?.focus();
        },
      },
      { type: 'separator' },
      {
        label: 'Snap Left',
        accelerator: 'CmdOrCtrl+Shift+Left',
        click: () => snapSidebar('left'),
      },
      {
        label: 'Snap Right',
        accelerator: 'CmdOrCtrl+Shift+Right',
        click: () => snapSidebar('right'),
      },
      { type: 'separator' },
      {
        label: 'Quit Echo IQ',
        click: () => app.quit(),
      },
    ]);

    newTray.setToolTip('Echo IQ');
    newTray.setContextMenu(contextMenu);

    newTray.on('click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });

    log('Tray', 'System tray created successfully');
    return newTray;
  } catch (err) {
    log('Tray', 'Failed to create tray (non-fatal):', err);
    return null;
  }
}

// ─── Sidebar Positioning ─────────────────────────────────────────

function snapSidebar(side: 'left' | 'right') {
  if (!mainWindow) return;
  const { width: screenW } = screen.getPrimaryDisplay().workAreaSize;
  const bounds = mainWindow.getBounds();
  const x = side === 'left' ? 0 : screenW - bounds.width;
  log('Window', `Snapping sidebar to ${side}: x=${x}`);
  mainWindow.setPosition(x, 0);
}

// ─── macOS Permissions ───────────────────────────────────────────

async function requestAudioPermissions(): Promise<boolean> {
  if (process.platform !== 'darwin') return true;

  const micStatus = systemPreferences.getMediaAccessStatus('microphone');
  log('Audio', `Microphone permission status: ${micStatus}`);

  if (micStatus === 'granted') return true;

  if (micStatus === 'not-determined') {
    log('Audio', 'Requesting microphone access...');
    const granted = await systemPreferences.askForMediaAccess('microphone');
    log('Audio', `Microphone access ${granted ? 'granted' : 'denied'}`);
    return granted;
  }

  log('Audio', 'Microphone permission denied — user must grant in System Preferences');
  return false;
}

// ─── App Lifecycle ───────────────────────────────────────────────

log('Boot', 'Waiting for app.whenReady()...');

app.whenReady().then(async () => {
  log('App', '=== app.whenReady() fired ===');

  try {
    // Request audio permissions on macOS before anything else
    // Create window FIRST so user sees the app immediately
    log('App', 'Creating sidebar window...');
    mainWindow = createSidebarWindow();

    // Request mic permission in background (non-blocking)
    requestAudioPermissions().then((audioOk) => {
      if (!audioOk) {
        log('App', 'WARNING: Microphone permission denied — audio capture will be limited');
      }
    });
    log('App', `Window created: id=${mainWindow.id}`);

    // Create tray (non-fatal if it fails)
    tray = createTray();

    // Register all IPC handlers
    log('App', 'Registering IPC handlers...');
    registerAudioHandlers(mainWindow);
    log('App', '  ✓ Audio handlers');
    registerTranscriptionHandlers(mainWindow);
    log('App', '  ✓ Transcription handlers');
    registerSuggestionHandlers(mainWindow);
    log('App', '  ✓ Suggestion handlers');
    registerWindowHandlers(mainWindow);
    log('App', '  ✓ Window handlers');
    registerStoreHandlers(mainWindow);
    log('App', '  ✓ Store handlers');

    // Seed suggestion-engine temperature from persisted settings
    const seededTemp = getSettings().temperature ?? 0.3;
    setSuggestionTemperature(seededTemp);
    log('App', `  ✓ Temperature seeded: ${Math.round(seededTemp * 100)}%`);

    // Global keyboard shortcuts for sidebar snapping
    const { globalShortcut } = await import('electron');
    globalShortcut.register('CmdOrCtrl+Shift+Left', () => snapSidebar('left'));
    globalShortcut.register('CmdOrCtrl+Shift+Right', () => snapSidebar('right'));
    log('App', '  ✓ Global shortcuts registered');

    mainWindow.on('closed', () => {
      log('App', 'Main window closed');
      mainWindow = null;
    });

    log('App', '=== Startup complete ===');

    // ScreenCaptureKit handles system audio — no setup wizard needed
    // macOS will prompt for "Screen Recording" permission on first use
  } catch (err) {
    log('FATAL', 'Startup failed:', err);
  }
});

app.on('window-all-closed', () => {
  log('App', 'All windows closed');
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  log('App', 'App activated (dock click)');
  if (!mainWindow && app.isReady()) {
    mainWindow = createSidebarWindow();
  }
});

app.on('before-quit', () => {
  log('App', 'App about to quit — wiping in-memory conversation memory');
  try {
    wipeConversationMemory();
  } catch (err) {
    log('App', 'wipeConversationMemory failed (non-fatal):', err);
  }
});

app.on('will-quit', async () => {
  log('App', 'App will quit — unregistering shortcuts');
  // Guard: if the app is shutting down before whenReady() fired (e.g. another
  // instance held the lock), globalShortcut throws "cannot be used before the
  // app is ready". Skip silently in that case — there's nothing to unregister.
  if (!app.isReady()) return;
  try {
    const { globalShortcut } = await import('electron');
    globalShortcut.unregisterAll();
  } catch (err) {
    log('App', `globalShortcut.unregisterAll skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
});

export { mainWindow, tray };
