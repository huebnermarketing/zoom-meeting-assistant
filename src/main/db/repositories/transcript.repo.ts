import { getDatabase } from '../database'
import { logger } from '../../utils/logger'

export function saveTranscript(transcript: {
  sessionId: string
  speaker: number
  text: string
  isFinal: boolean
  confidence: number
}): void {
  try {
    const db = getDatabase()
    db.prepare(
      'INSERT INTO transcripts (session_id, speaker, text, is_final, confidence, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      transcript.sessionId,
      transcript.speaker,
      transcript.text,
      transcript.isFinal ? 1 : 0,
      transcript.confidence,
      Date.now()
    )
  } catch (err) {
    logger.error(
      { err: String(err), sessionId: transcript.sessionId },
      'Failed to save transcript'
    )
    throw err
  }
}
