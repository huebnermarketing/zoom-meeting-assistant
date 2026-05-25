import express, { type Express } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './env.js'
import { errorHandler } from './middleware/error.js'
import { profileRouter } from './routes/profile.js'
import { booksRouter } from './routes/books.js'
import { swapsRouter } from './routes/swaps.js'
import { messagesRouterScoped } from './routes/messages.js'
import { reviewsRouter } from './routes/reviews.js'
import { wishlistRouter } from './routes/wishlist.js'
import { notificationsRouter } from './routes/notifications.js'

export function createApp(): Express {
  const app = express()
  app.use(helmet())
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }))
  app.use(express.json({ limit: '1mb' }))
  app.get('/healthz', (_req, res) => res.json({ ok: true }))
  app.use('/api/v1/profile', profileRouter)
  app.use('/api/v1/books', booksRouter)
  app.use('/api/v1/swaps', swapsRouter)
  app.use('/api/v1/swaps', messagesRouterScoped)
  app.use('/api/v1/reviews', reviewsRouter)
  app.use('/api/v1/wishlist', wishlistRouter)
  app.use('/api/v1/notifications', notificationsRouter)
  app.use(errorHandler)
  return app
}
