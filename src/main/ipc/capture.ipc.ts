import { ipcMain, BrowserWindow } from 'electron'
import { SessionService } from '../services/session.service'
import { getSettings } from '../store/settings.store'
import type { CopilotEvent } from '../../types'
import { logger } from '../utils/logger'

export function registerCaptureIpc(mainWindow: BrowserWindow, sessionService: SessionService): void {
  ipcMain.handle('capture:start', async () => {
    try {
      const settings = getSettings()

      const sessionId = await sessionService.start(settings, (event: CopilotEvent) => {
        try {
          switch (event.type) {
            case 'transcript':
              mainWindow.webContents.send('transcript:new', event.data)
              break
            case 'suggestion':
              mainWindow.webContents.send('suggestion:new', event.data)
              break
            case 'status':
              mainWindow.webContents.send('capture:status', event.data)
              break
          }
        } catch (err) {
          logger.error({ err: String(err) }, 'Error sending IPC event')
        }
      })

      return { sessionId }
    } catch (err) {
      logger.error({ err: String(err) }, 'Failed to start capture via IPC')
      throw err
    }
  })

  ipcMain.handle('capture:stop', async () => {
    try {
      const sessionId = await sessionService.stop()
      mainWindow.webContents.send('capture:status', { status: 'stopped' })
      mainWindow.webContents.send('session:saved', { sessionId })
      return { sessionId }
    } catch (err) {
      logger.error({ err: String(err) }, 'Failed to stop capture via IPC')
      throw err
    }
  })
}
