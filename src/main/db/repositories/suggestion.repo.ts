import { getDatabase } from '../database'
import { logger } from '../../utils/logger'
import type { Suggestion } from '../../../types'

export function saveSuggestion(suggestion: Suggestion): void {
  try {
    const db = getDatabase()
    db.prepare(
      `INSERT INTO suggestions (session_id, type, urgency, headline, suggestion, bullets, follow_up, triggered_by, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      suggestion.sessionId,
      suggestion.type,
      suggestion.urgency,
      suggestion.headline,
      suggestion.suggestion,
      JSON.stringify(suggestion.bullets),
      suggestion.followUp,
      suggestion.triggeredBy,
      suggestion.latencyMs,
      suggestion.timestamp.getTime()
    )
  } catch (err) {
    logger.error(
      { err: String(err), sessionId: suggestion.sessionId },
      'Failed to save suggestion'
    )
    throw err
  }
}
