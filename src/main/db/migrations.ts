import { getDatabase } from './database'
import { logger } from '../utils/logger'

export function runMigrations(): void {
  const db = getDatabase()

  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        duration_seconds INTEGER,
        platform TEXT,
        rep_name TEXT,
        suggestion_count INTEGER DEFAULT 0,
        transcript_count INTEGER DEFAULT 0
      )
    `)

    db.exec(`
      CREATE TABLE IF NOT EXISTS transcripts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        speaker INTEGER NOT NULL,
        text TEXT NOT NULL,
        is_final INTEGER NOT NULL DEFAULT 0,
        confidence REAL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `)

    db.exec(`
      CREATE TABLE IF NOT EXISTS suggestions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        type TEXT NOT NULL,
        urgency TEXT NOT NULL,
        headline TEXT NOT NULL,
        suggestion TEXT NOT NULL,
        bullets TEXT,
        follow_up TEXT,
        triggered_by TEXT,
        latency_ms INTEGER,
        was_helpful INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id)
      )
    `)

    logger.info({}, 'Database migrations complete')
  } catch (err) {
    logger.error({ err: String(err) }, 'Migration failed')
    throw err
  }
}
