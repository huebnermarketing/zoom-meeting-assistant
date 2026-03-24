import { v4 as uuid } from 'uuid'
import os from 'os'
import type { Settings, TranscriptLine, CopilotEvent } from '../../types'
import { createTranscriptionSession } from './transcription.service'
import { generateSuggestion, resetRateLimit } from './claude.service'
import { startCapture } from '../capture'
import { createSession, endSession } from '../db/repositories/session.repo'
import { saveTranscript } from '../db/repositories/transcript.repo'
import { saveSuggestion } from '../db/repositories/suggestion.repo'
import { logger } from '../utils/logger'

export class SessionService {
  private sessionId: string | null = null
  private stopCaptureFn: (() => void) | null = null
  private transcriptionSession: { sendAudio: (chunk: Buffer) => void; close: () => void } | null = null
  private recentTranscripts: string[] = []
  private isRunning = false

  async start(settings: Settings, onEvent: (e: CopilotEvent) => void): Promise<string> {
    if (this.isRunning) {
      throw new Error('Session already running')
    }

    const sessionId = uuid()
    this.sessionId = sessionId
    this.isRunning = true
    this.recentTranscripts = []
    resetRateLimit()

    try {
      // Create DB session
      createSession({
        id: sessionId,
        startedAt: new Date(),
        platform: os.platform(),
        repName: settings.repName
      })

      onEvent({ type: 'status', data: { status: 'connecting', message: 'Starting audio capture...' } })

      // Create transcription session (OpenAI Whisper)
      this.transcriptionSession = createTranscriptionSession(
        settings.openaiApiKey,
        sessionId,
        settings.speakerMap,
        (line: TranscriptLine) => this.onTranscript(line, settings, onEvent),
        (err: Error) => {
          logger.error({ err: err.message, sessionId }, 'Transcription error in session')
          onEvent({ type: 'status', data: { status: 'error', message: `Transcription error: ${err.message}` } })
        }
      )

      // Start audio capture
      this.stopCaptureFn = startCapture(
        (chunk: Buffer) => {
          if (this.transcriptionSession) {
            this.transcriptionSession.sendAudio(chunk)
          }
        },
        (err: Error) => {
          logger.error({ err: err.message, sessionId }, 'Audio capture fatal error')
          onEvent({ type: 'status', data: { status: 'error', message: err.message } })
        }
      )

      onEvent({ type: 'status', data: { status: 'active', message: 'Listening...' } })
      logger.info({ sessionId }, 'Session started')

      return sessionId
    } catch (err) {
      this.isRunning = false
      this.sessionId = null
      logger.error({ err: String(err), sessionId }, 'Failed to start session')
      onEvent({ type: 'status', data: { status: 'error', message: `Failed to start: ${String(err)}` } })
      throw err
    }
  }

  async stop(): Promise<string> {
    const sessionId = this.sessionId
    if (!sessionId) {
      throw new Error('No session running')
    }

    try {
      if (this.stopCaptureFn) {
        this.stopCaptureFn()
        this.stopCaptureFn = null
      }

      if (this.transcriptionSession) {
        this.transcriptionSession.close()
        this.transcriptionSession = null
      }

      endSession(sessionId)

      this.isRunning = false
      this.sessionId = null
      this.recentTranscripts = []

      logger.info({ sessionId }, 'Session stopped')
      return sessionId
    } catch (err) {
      logger.error({ err: String(err), sessionId }, 'Error stopping session')
      this.isRunning = false
      this.sessionId = null
      throw err
    }
  }

  private async onTranscript(
    line: TranscriptLine,
    settings: Settings,
    onEvent: (e: CopilotEvent) => void
  ): Promise<void> {
    const sessionId = this.sessionId
    if (!sessionId) return

    try {
      // Emit transcript to renderer
      onEvent({ type: 'transcript', data: line })

      // Only process final transcripts for DB and Claude
      if (!line.isFinal) return

      // Save to DB
      saveTranscript({
        sessionId,
        speaker: line.speaker,
        text: line.text,
        isFinal: line.isFinal,
        confidence: line.confidence
      })

      // Buffer recent transcripts for context
      this.recentTranscripts.push(`${line.speakerLabel}: ${line.text}`)
      if (this.recentTranscripts.length > 10) {
        this.recentTranscripts.shift()
      }

      // Only call Claude for prospect speech that is final + speech_final
      if (
        line.speechFinal &&
        line.speakerLabel === 'prospect' &&
        line.text.trim().length > 0
      ) {
        const suggestion = await generateSuggestion(
          settings.openaiApiKey,
          settings,
          sessionId,
          line.text,
          this.recentTranscripts.slice(0, -1) // exclude current line from context
        )

        if (suggestion) {
          saveSuggestion(suggestion)
          onEvent({ type: 'suggestion', data: suggestion })
        }
      }
    } catch (err) {
      logger.error({ err: String(err), sessionId }, 'Error processing transcript')
    }
  }

  getSessionId(): string | null {
    return this.sessionId
  }

  getIsRunning(): boolean {
    return this.isRunning
  }
}
