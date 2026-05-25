import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { admin } from './setup.js'

const SKIP = !process.env.TEST_USER_JWT

const tokenA = process.env.TEST_USER_JWT ?? ''
const userAId = process.env.TEST_USER_ID ?? ''
const tokenB = process.env.TEST_USER_B_JWT ?? ''
const userBId = process.env.TEST_USER_B_ID ?? ''

const app = createApp()

describe.skipIf(SKIP)('notifications', () => {
  let notifForA = ''
  let notifForB = ''

  beforeAll(async () => {
    // Insert test notifications directly via admin
    const { data: nA, error: eA } = await admin.from('notifications').insert({
      user_id: userAId,
      kind: 'swap_update',
      payload: { test: true, action: 'test_notification_a' },
      read: false,
    }).select('id').single()
    if (eA) throw new Error(eA.message)
    notifForA = nA!.id as string

    if (userBId && tokenB) {
      const { data: nB, error: eB } = await admin.from('notifications').insert({
        user_id: userBId,
        kind: 'swap_update',
        payload: { test: true, action: 'test_notification_b' },
        read: false,
      }).select('id').single()
      if (eB) throw new Error(eB.message)
      notifForB = nB!.id as string
    }
  })

  afterAll(async () => {
    const ids = [notifForA, notifForB].filter(Boolean)
    if (ids.length) {
      await admin.from('notifications').delete().in('id', ids)
    }
  })

  it('GET /notifications returns an array', async () => {
    const res = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${tokenA}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
  })

  it('POST /notifications/:id/read marks notification as read', async () => {
    const res = await request(app)
      .post(`/api/v1/notifications/${notifForA}/read`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(res.status).toBe(200)
    expect(res.body.data.read).toBe(true)
    expect(res.body.data.id).toBe(notifForA)
  })

  it('POST /notifications/:id/read on non-existent id → 404', async () => {
    const fakeId = '00000000-0000-0000-0000-000000000000'
    const res = await request(app)
      .post(`/api/v1/notifications/${fakeId}/read`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(res.status).toBe(404)
  })

  it.skipIf(!tokenB || !userBId)(
    'cannot mark another user\'s notification → 404',
    async () => {
      // User A tries to mark User B's notification
      const res = await request(app)
        .post(`/api/v1/notifications/${notifForB}/read`)
        .set('Authorization', `Bearer ${tokenA}`)
      expect(res.status).toBe(404)
    },
  )
})
