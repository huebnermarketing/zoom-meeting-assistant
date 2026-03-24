import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import { logger } from '../utils/logger'

const DB_PATH = path.join(app.getPath('userData'), 'copilot.db')

let db: Database.Database

export function getDatabase(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    logger.info({ path: DB_PATH }, 'Database opened')
  }
  return db
}

export function closeDatabase(): void {
  if (db) {
    db.close()
    logger.info({}, 'Database closed')
  }
}
