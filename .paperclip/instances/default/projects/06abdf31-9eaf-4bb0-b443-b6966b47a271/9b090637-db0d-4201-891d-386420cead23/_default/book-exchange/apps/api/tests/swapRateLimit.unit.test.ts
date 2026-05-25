import { describe, it, expect } from 'vitest'
import express from 'express'
import request from 'supertest'
import { SignJWT } from 'jose'
import { requireUser } from '../src/middleware/auth.js'
import { createSwapLimiter } from '../src/routes/swaps.js'
import { errorHandler } from '../src/middleware/error.js'

const JWT_SECRET = process.env['SUPABASE_JWT_SECRET'] ?? 'test-jwt-secret-that-is-at-least-32-chars-long'
const secret = new TextEncoder().encode(JWT_SECRET)

async function makeJwt(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, email: `${userId}@test.com` })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(secret)
}

/** Minimal app: auth → rate limiter → immediate 200 (no Supabase) */
function makeApp() {
  const app = express()
  app.use(express.json())
  app.post('/api/v1/swaps', requireUser, createSwapLimiter, (_req, res) => res.json({ ok: true }))
  app.use(errorHandler)
  return app
}

describe('POST /api/v1/swaps — HTTP rate limit 10 req/hr per user', () => {
  it('allows requests 1–10 and blocks the 11th', async () => {
    const app = makeApp()
    const token = await makeJwt('rl-test-user-1')
    const auth = `Bearer ${token}`

    for (let i = 0; i < 10; i++) {
      const r = await request(app).post('/api/v1/swaps').set('Authorization', auth).send({})
      expect(r.status).not.toBe(429)
    }

    const eleventh = await request(app).post('/api/v1/swaps').set('Authorization', auth).send({})
    expect(eleventh.status).toBe(429)
  })

  it('rate limit is keyed per user — different users are independent', async () => {
    const app = makeApp()
    const tokenA = await makeJwt('rl-test-user-a')
    const tokenB = await makeJwt('rl-test-user-b')

    // exhaust user-a
    for (let i = 0; i < 10; i++) {
      await request(app).post('/api/v1/swaps').set('Authorization', `Bearer ${tokenA}`).send({})
    }
    const aBlocked = await request(app).post('/api/v1/swaps').set('Authorization', `Bearer ${tokenA}`).send({})
    expect(aBlocked.status).toBe(429)

    // user-b first request is not blocked
    const bFirst = await request(app).post('/api/v1/swaps').set('Authorization', `Bearer ${tokenB}`).send({})
    expect(bFirst.status).not.toBe(429)
  })

  it('unauthenticated request returns 401, not 429', async () => {
    const app = makeApp()
    const r = await request(app).post('/api/v1/swaps').send({})
    expect(r.status).toBe(401)
  })
})
