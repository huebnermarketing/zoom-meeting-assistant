import log from 'electron-log'

log.transports.file.level = 'info'
log.transports.console.level = 'debug'

function maskSensitive(obj: Record<string, unknown>): Record<string, unknown> {
  const masked = { ...obj }
  for (const key of Object.keys(masked)) {
    if (
      typeof masked[key] === 'string' &&
      (key.toLowerCase().includes('key') || key.toLowerCase().includes('token'))
    ) {
      const val = masked[key] as string
      masked[key] = val.length > 8 ? val.slice(0, 8) + '...' : '***'
    }
  }
  return masked
}

export const logger = {
  info: (context: Record<string, unknown>, message?: string): void => {
    log.info(message || '', maskSensitive(context))
  },
  warn: (context: Record<string, unknown>, message?: string): void => {
    log.warn(message || '', maskSensitive(context))
  },
  error: (context: Record<string, unknown>, message?: string): void => {
    log.error(message || '', maskSensitive(context))
  },
  debug: (context: Record<string, unknown>, message?: string): void => {
    log.debug(message || '', maskSensitive(context))
  }
}
