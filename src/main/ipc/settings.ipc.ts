import { ipcMain } from 'electron'
import { getSettings, saveSettings } from '../store/settings.store'
import type { Settings } from '../../types'
import { logger } from '../utils/logger'

export function registerSettingsIpc(): void {
  ipcMain.handle('settings:get', async () => {
    try {
      return getSettings()
    } catch (err) {
      logger.error({ err: String(err) }, 'Failed to get settings via IPC')
      throw err
    }
  })

  ipcMain.handle('settings:save', async (_event, partial: Partial<Settings>) => {
    try {
      saveSettings(partial)
      return { success: true }
    } catch (err) {
      logger.error({ err: String(err) }, 'Failed to save settings via IPC')
      throw err
    }
  })
}
