import { spawn, ChildProcess } from 'child_process'
import { app } from 'electron'
import path from 'path'
import { logger } from '../utils/logger'

export function startWindowsCapture(onChunk: (chunk: Buffer) => void, onError?: (err: Error) => void): () => void {
  const helperName = 'AudioCapture.exe'
  const helperPath = app.isPackaged
    ? path.join(process.resourcesPath, helperName)
    : path.join(__dirname, '../../resources', helperName)

  let process_: ChildProcess | null = null
  let restartCount = 0
  let stopped = false
  const MAX_RESTARTS = 3
  const BACKOFF_BASE = 1000

  function launch(): void {
    if (stopped) return

    logger.info({ helperPath, restartCount }, 'Launching Windows audio capture')

    process_ = spawn(helperPath, [
      '--samplerate', '16000',
      '--channels', '1',
      '--format', 'pcm16',
      '--mode', 'loopback'
    ])

    process_.stdout?.on('data', (data: Buffer) => {
      onChunk(data)
    })

    process_.stderr?.on('data', (data: Buffer) => {
      logger.warn({ message: data.toString().trim() }, 'Audio capture stderr')
    })

    process_.on('exit', (code) => {
      if (stopped) return
      logger.warn({ exitCode: code, restartCount }, 'Audio capture process exited')

      if (restartCount < MAX_RESTARTS) {
        const delay = BACKOFF_BASE * Math.pow(2, restartCount)
        restartCount++
        logger.info({ delay, attempt: restartCount }, 'Restarting audio capture')
        setTimeout(launch, delay)
      } else {
        logger.error({ restartCount }, 'Audio capture max restarts reached')
        if (onError) onError(new Error('Windows audio capture failed after maximum restart attempts'))
      }
    })

    process_.on('error', (err) => {
      logger.error({ err: err.message }, 'Audio capture process error')
    })
  }

  launch()

  return () => {
    stopped = true
    if (process_) {
      process_.kill()
      process_ = null
    }
    logger.info({}, 'Windows audio capture stopped')
  }
}
