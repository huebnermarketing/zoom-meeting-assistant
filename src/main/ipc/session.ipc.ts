import { ipcMain } from 'electron'
import { getSessionHistory } from '../db/repositories/session.repo'
import { logger } from '../utils/logger'

export function registerSessionIpc(): void {
  ipcMain.handle('session:history', async (_event, args: { limit: number }) => {
    try {
      return getSessionHistory(args.limit)
    } catch (err) {
      logger.error({ err: String(err) }, 'Failed to get session history via IPC')
      throw err
    }
  })
}
