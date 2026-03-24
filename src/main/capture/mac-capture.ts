import { spawn, ChildProcess } from 'child_process'
import { app } from 'electron'
import path from 'path'
import { logger } from '../utils/logger'

export function startMacCapture(onChunk: (chunk: Buffer) => void, onError?: (err: Error) => void): () => void {
  const helperName = 'MacAudioCapture'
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

    logger.info({ helperPath, restartCount }, 'Launching macOS audio capture')

    process_ = spawn(helperPath, ['--samplerate', '16000'])

    process_.stdout?.on('data', (data: Buffer) => {
      onChunk(data)
    })

    process_.stderr?.on('data', (data: Buffer) => {
      logger.warn({ message: data.toString().trim() }, 'Mac audio capture stderr')
    })

    process_.on('exit', (code) => {
      if (stopped) return
      logger.warn({ exitCode: code, restartCount }, 'Mac audio capture process exited')

      if (restartCount < MAX_RESTARTS) {
        const delay = BACKOFF_BASE * Math.pow(2, restartCount)
        restartCount++
        logger.info({ delay, attempt: restartCount }, 'Restarting Mac audio capture')
        setTimeout(launch, delay)
      } else {
        logger.error({ restartCount }, 'Mac audio capture max restarts reached')
        if (onError) onError(new Error('Mac audio capture failed after maximum restart attempts'))
      }
    })

    process_.on('error', (err) => {
      logger.error({ err: err.message }, 'Mac audio capture process error')
    })
  }

  launch()

  return () => {
    stopped = true
    if (process_) {
      process_.kill()
      process_ = null
    }
    logger.info({}, 'Mac audio capture stopped')
  }
}
