import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { requireUser } from '../src/middleware/auth.js'
import { errorHandler } from '../src/middleware/error.js'

describe('requireUser', () => {
  it('returns 401 without Authorization header', async () => {
    const app = createApp()
    app.get('/me', requireUser, (req, res) => res.json({ id: req.user!.id }))
    app.use(errorHandler)
    const r = await request(app).get('/me')
    expect(r.status).toBe(401)
    expect(r.body.error.code).toBe('AUTH_REQUIRED')
  })
})
