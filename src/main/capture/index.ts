import os from 'os'
import { startWindowsCapture } from './windows-capture'
import { startMacCapture } from './mac-capture'
import { logger } from '../utils/logger'
import { CaptureError } from '../utils/errors'

export function startCapture(onChunk: (chunk: Buffer) => void, onError?: (err: Error) => void): () => void {
  const platform = os.platform()
  logger.info({ platform }, 'Starting audio capture')

  if (platform === 'win32') {
    return startWindowsCapture(onChunk, onError)
  } else if (platform === 'darwin') {
    return startMacCapture(onChunk, onError)
  } else {
    throw new CaptureError(`Unsupported platform: ${platform}`, platform)
  }
}
