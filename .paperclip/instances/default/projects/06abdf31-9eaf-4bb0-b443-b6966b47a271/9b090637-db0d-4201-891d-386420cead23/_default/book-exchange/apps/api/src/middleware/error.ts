import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import { ApiError } from '../lib/response.js'
import { logger } from '../logger.js'

export const asyncH = (fn: RequestHandler): RequestHandler =>
  (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ ok: false, error: { code: err.code, message: err.message } })
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: err.issues[0]?.message ?? 'Invalid input' } })
  }
  logger.error({ err }, 'unhandled error')
  return res.status(500).json({ ok: false, error: { code: 'INTERNAL', message: 'Internal error' } })
}
