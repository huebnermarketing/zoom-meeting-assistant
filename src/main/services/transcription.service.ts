import { File as NodeFile } from 'node:buffer'
// Polyfill File global for OpenAI SDK in Electron's Node.js environment
if (typeof globalThis.File === 'undefined') {
  (globalThis as Record<string, unknown>).File = NodeFile as unknown
}

import OpenAI, { toFile } from 'openai'
import { v4 as uuid } from 'uuid'
import type { TranscriptLine } from '../../types'
import { logger } from '../utils/logger'

interface TranscriptionSession {
  sendAudio: (chunk: Buffer) => void
  close: () => void
}

// 7 seconds of audio per chunk — gives Whisper enough context for accurate results
const CHUNK_DURATION_MS = 7000
// Minimum 3 seconds of audio before we bother sending to Whisper
const MIN_CHUNK_SIZE = 16000 * 2 * 3 // 3 seconds of 16kHz 16-bit mono
// RMS energy threshold — below this, audio is silence/noise and we skip it
// Raised from 500 to 800 to filter out background noise and low hum
const SILENCE_RMS_THRESHOLD = 800
// Percentage of audio frames that must be above speech threshold to consider it speech
const SPEECH_FRAME_RATIO = 0.15
// Per-frame speech threshold (individual sample magnitude)
const SPEECH_FRAME_THRESHOLD = 1500

// Common Whisper hallucinations on silence — filter these out
const HALLUCINATION_PATTERNS = [
  /^you\.?$/i,
  /^thanks?\.?$/i,
  /^bye[\s.!,]*$/i,
  /^okay[\s.!,]*$/i,
  /^yeah\.?$/i,
  /^yes\.?$/i,
  /^no\.?$/i,
  /^the end\.?$/i,
  /^thank you[\s.!,]*$/i,
  /^thank you very much[\s.!,]*$/i,
  /^thank you for watching\.?$/i,
  /^thanks for watching\.?$/i,
  /^please subscribe\.?$/i,
  /^i don'?t know\.?$/i,
  /^i don'?t get it\.?$/i,
  /^hello[\s.!,]*$/i,
  /^hi[\s.!,]*$/i,
  /^hey[\s.!,]*$/i,
  /^hmm+\.?$/i,
  /^uh+\.?$/i,
  /^um+\.?$/i,
  /^ah+\.?$/i,
  /^oh+\.?$/i,
  /^so[\s.!,]*$/i,
  /^right[\s.!,]*$/i,
  /^sure[\s.!,]*$/i,
  /^\.+$/,
  /^\s*$/,
  /^you you\.?$/i,
  /^bye[.\s]*bye[.\s]*$/i,
  /^okay[.\s]*okay[.\s]*$/i,
  /^thank[.\s]*you[.\s]*thank[.\s]*you\.?$/i,
  /^one[.\s,]*two[.\s,]*three/i,
  /^music[\s.]*$/i,
  /^applause[\s.]*$/i,
  /^laughter[\s.]*$/i,
  /^\[.*\]$/,          // [Music], [Applause], etc.
  /^\(.*\)$/,          // (Music), (Applause), etc.
  /^♪.*$/,             // Music notes
  // Repeated words/phrases: "Okay. Okay. Okay." or "Bye. Bye. Bye."
  /^(.{1,20})[.\s,!?]+\1/i,
  // Very repetitive text (same word 2+ times)
  /\b(\w+)\b(?:\s*[.,!?]*\s*\1\b){1,}/i,
  // Single repeated character patterns
  /^(.)\1{3,}/
]

// Minimum word count for a transcript to be considered real speech
const MIN_WORD_COUNT = 4
// Maximum ratio of unique words to total — filters "you you you you" style hallucinations
const MIN_UNIQUE_WORD_RATIO = 0.4

export function createTranscriptionSession(
  apiKey: string,
  sessionId: string,
  speakerMap: { rep: number; prospect: number },
  onTranscript: (line: TranscriptLine) => void,
  onError: (err: Error) => void
): TranscriptionSession {
  const client = new OpenAI({ apiKey })
  let audioBuffer: Buffer[] = []
  let bufferSize = 0
  let chunkTimer: ReturnType<typeof setInterval> | null = null
  let closed = false

  /**
   * Calculate RMS (root-mean-square) energy of 16-bit PCM audio.
   * Returns 0 for silence, higher values for louder audio.
   * Typical speech is 1000-10000, silence/noise is < 200.
   */
  function calculateRMS(pcmData: Buffer): number {
    const samples = pcmData.length / 2 // 16-bit = 2 bytes per sample
    if (samples === 0) return 0

    let sumSquares = 0
    for (let i = 0; i < pcmData.length - 1; i += 2) {
      const sample = pcmData.readInt16LE(i)
      sumSquares += sample * sample
    }

    return Math.sqrt(sumSquares / samples)
  }

  /**
   * Check what percentage of audio frames exceed speech threshold.
   * Real speech has bursts of high amplitude; background noise is consistently low.
   * This catches cases where RMS is above threshold due to a brief click/pop
   * but most of the audio is actually silence.
   */
  function getSpeechFrameRatio(pcmData: Buffer): number {
    const samples = pcmData.length / 2
    if (samples === 0) return 0

    let speechFrames = 0
    for (let i = 0; i < pcmData.length - 1; i += 2) {
      const sample = Math.abs(pcmData.readInt16LE(i))
      if (sample > SPEECH_FRAME_THRESHOLD) {
        speechFrames++
      }
    }

    return speechFrames / samples
  }

  /**
   * Check if text looks like a Whisper hallucination.
   * Whisper often outputs "you", "thanks", "bye" etc. when given silence or noise.
   */
  function isHallucination(text: string): boolean {
    const trimmed = text.trim()
    if (trimmed.length < 3) return true

    const words = trimmed.split(/\s+/)
    const wordCount = words.length

    // Must have at least MIN_WORD_COUNT words to be real speech
    if (wordCount < MIN_WORD_COUNT) return true

    // Check unique word ratio — "you you you you" has ratio 0.25, real speech is > 0.4
    const uniqueWords = new Set(words.map(w => w.toLowerCase().replace(/[.,!?]/g, '')))
    if (wordCount > 3 && uniqueWords.size / wordCount < MIN_UNIQUE_WORD_RATIO) {
      return true
    }

    // Check against known hallucination patterns
    return HALLUCINATION_PATTERNS.some((pattern) => pattern.test(trimmed))
  }

  async function transcribeChunk(pcmData: Buffer): Promise<void> {
    if (pcmData.length < MIN_CHUNK_SIZE) {
      logger.debug({ sessionId, size: pcmData.length }, 'Chunk too small, skipping')
      return
    }

    // Check audio energy — skip silence
    const rms = calculateRMS(pcmData)
    if (rms < SILENCE_RMS_THRESHOLD) {
      logger.debug({ sessionId, rms: Math.round(rms) }, 'Audio below silence threshold, skipping')
      return
    }

    // Check what fraction of frames have speech-level amplitude
    // Filters out brief pops/clicks that raise RMS but aren't real speech
    const speechRatio = getSpeechFrameRatio(pcmData)
    if (speechRatio < SPEECH_FRAME_RATIO) {
      logger.debug({ sessionId, rms: Math.round(rms), speechRatio: speechRatio.toFixed(3) }, 'Too few speech frames, skipping')
      return
    }

    try {
      const wavBuffer = createWavBuffer(pcmData, 16000, 1, 16)
      const file = await toFile(wavBuffer, 'audio.wav', { type: 'audio/wav' })

      const response = await client.audio.transcriptions.create({
        model: 'whisper-1',
        file,
        language: 'en',
        response_format: 'verbose_json',
        timestamp_granularities: ['segment']
      })

      const text = response.text?.trim()
      if (!text) return

      // Filter out Whisper hallucinations
      if (isHallucination(text)) {
        logger.debug({ sessionId, text, rms: Math.round(rms) }, 'Filtered hallucination')
        return
      }

      logger.info({ sessionId, text, rms: Math.round(rms) }, 'Transcription received')

      const line: TranscriptLine = {
        id: uuid(),
        sessionId,
        speaker: speakerMap.prospect,
        speakerLabel: 'prospect',
        text,
        isFinal: true,
        speechFinal: true,
        confidence: 1.0,
        timestamp: new Date()
      }

      onTranscript(line)
    } catch (err) {
      logger.error({ err: String(err), sessionId }, 'Whisper transcription failed')
      // Don't propagate transient errors as session errors — just log and continue
      if (String(err).includes('timeout') || String(err).includes('rate')) {
        logger.warn({ sessionId }, 'Transient Whisper error, continuing')
      } else {
        onError(new Error(`Transcription failed: ${String(err)}`))
      }
    }
  }

  function flushBuffer(): void {
    if (audioBuffer.length === 0 || bufferSize === 0) return

    const combined = Buffer.concat(audioBuffer)
    audioBuffer = []
    bufferSize = 0

    transcribeChunk(combined)
  }

  chunkTimer = setInterval(() => {
    if (!closed) {
      flushBuffer()
    }
  }, CHUNK_DURATION_MS)

  logger.info({ sessionId }, 'OpenAI transcription session created')

  return {
    sendAudio: (chunk: Buffer) => {
      if (closed) return
      audioBuffer.push(chunk)
      bufferSize += chunk.length
    },
    close: () => {
      closed = true
      if (chunkTimer) {
        clearInterval(chunkTimer)
        chunkTimer = null
      }
      flushBuffer()
      logger.info({ sessionId }, 'OpenAI transcription session closed')
    }
  }
}

function createWavBuffer(pcmData: Buffer, sampleRate: number, channels: number, bitsPerSample: number): Buffer {
  const byteRate = sampleRate * channels * (bitsPerSample / 8)
  const blockAlign = channels * (bitsPerSample / 8)
  const dataSize = pcmData.length
  const headerSize = 44

  const header = Buffer.alloc(headerSize)

  header.write('RIFF', 0)
  header.writeUInt32LE(dataSize + headerSize - 8, 4)
  header.write('WAVE', 8)

  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(blockAlign, 32)
  header.writeUInt16LE(bitsPerSample, 34)

  header.write('data', 36)
  header.writeUInt32LE(dataSize, 40)

  return Buffer.concat([header, pcmData])
}
