import { BrowserWindow } from 'electron'
import { SessionService } from '../services/session.service'
import { registerCaptureIpc } from './capture.ipc'
import { registerSettingsIpc } from './settings.ipc'
import { registerSessionIpc } from './session.ipc'

export function registerIpcHandlers(mainWindow: BrowserWindow, sessionService: SessionService): void {
  registerCaptureIpc(mainWindow, sessionService)
  registerSettingsIpc()
  registerSessionIpc()
}
