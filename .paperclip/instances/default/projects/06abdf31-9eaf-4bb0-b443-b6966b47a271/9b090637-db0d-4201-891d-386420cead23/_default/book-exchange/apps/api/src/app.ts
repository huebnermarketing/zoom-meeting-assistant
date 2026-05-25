import express, { type Express } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './env.js'
import { errorHandler } from './middleware/error.js'

export function createApp(): Express {
  const app = express()
  app.use(helmet())
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }))
  app.use(express.json({ limit: '1mb' }))
  app.get('/healthz', (_req, res) => res.json({ ok: true }))
  // routes get mounted here in later tasks
  app.use(errorHandler)
  return app
}
