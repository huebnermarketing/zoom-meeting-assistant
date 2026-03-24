import { app, BrowserWindow } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { createSidebarWindow } from './windows'
import { createTray } from './tray'
import { registerIpcHandlers } from './ipc'
import { SessionService } from './services/session.service'
import { runMigrations } from './db/migrations'
import { closeDatabase } from './db/database'
import { logger } from './utils/logger'

const sessionService = new SessionService()

// Single instance lock
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.whenReady().then(() => {
  try {
    electronApp.setAppUserModelId('com.salescopilot.app')

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    // Run DB migrations
    runMigrations()

    // Create windows
    const mainWindow = createSidebarWindow()

    // Register IPC handlers
    registerIpcHandlers(mainWindow, sessionService)

    // Create system tray
    createTray()

    logger.info({}, 'App ready')
  } catch (err) {
    logger.error({ err: String(err) }, 'Error during app initialization')
  }
})

app.on('before-quit', async () => {
  try {
    if (sessionService.getIsRunning()) {
      await sessionService.stop()
    }
    closeDatabase()
  } catch (err) {
    logger.error({ err: String(err) }, 'Error during shutdown')
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
