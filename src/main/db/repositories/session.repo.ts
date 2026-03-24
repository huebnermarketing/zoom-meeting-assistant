import { getDatabase } from '../database'
import { logger } from '../../utils/logger'

interface SessionRow {
  id: string
  started_at: number
  ended_at: number | null
  duration_seconds: number | null
  platform: string | null
  rep_name: string | null
  suggestion_count: number
  transcript_count: number
}

export function createSession(session: {
  id: string
  startedAt: Date
  platform: string
  repName: string
}): void {
  try {
    const db = getDatabase()
    db.prepare(
      'INSERT INTO sessions (id, started_at, platform, rep_name) VALUES (?, ?, ?, ?)'
    ).run(session.id, session.startedAt.getTime(), session.platform, session.repName)
    logger.info({ sessionId: session.id }, 'Session created')
  } catch (err) {
    logger.error({ err: String(err), sessionId: session.id }, 'Failed to create session')
    throw err
  }
}

export function endSession(sessionId: string): void {
  try {
    const db = getDatabase()
    const session = db
      .prepare('SELECT started_at FROM sessions WHERE id = ?')
      .get(sessionId) as SessionRow | undefined
    if (!session) return

    const endedAt = Date.now()
    const durationSeconds = Math.floor((endedAt - session.started_at) / 1000)

    const suggestionCount = (
      db
        .prepare('SELECT COUNT(*) as count FROM suggestions WHERE session_id = ?')
        .get(sessionId) as { count: number }
    ).count
    const transcriptCount = (
      db
        .prepare('SELECT COUNT(*) as count FROM transcripts WHERE session_id = ?')
        .get(sessionId) as { count: number }
    ).count

    db.prepare(
      'UPDATE sessions SET ended_at = ?, duration_seconds = ?, suggestion_count = ?, transcript_count = ? WHERE id = ?'
    ).run(endedAt, durationSeconds, suggestionCount, transcriptCount, sessionId)

    logger.info({ sessionId, durationSeconds }, 'Session ended')
  } catch (err) {
    logger.error({ err: String(err), sessionId }, 'Failed to end session')
    throw err
  }
}

export function getSessionHistory(limit: number): SessionRow[] {
  try {
    const db = getDatabase()
    return db
      .prepare('SELECT * FROM sessions ORDER BY started_at DESC LIMIT ?')
      .all(limit) as SessionRow[]
  } catch (err) {
    logger.error({ err: String(err) }, 'Failed to get session history')
    throw err
  }
}
