import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { admin } from './setup.js'

async function ensureUserAndToken() {
  const token = process.env.TEST_USER_JWT
  const userId = process.env.TEST_USER_ID
  if (!token || !userId) throw new Error('Set TEST_USER_JWT and TEST_USER_ID')
  await admin.from('profiles').upsert({
    id: userId,
    display_name: 'Tester',
    city: 'Mumbai',
    home_point: 'SRID=4326;POINT(72.8777 19.0760)',
    approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
  })
  return { token, userId }
}

const SKIP = !process.env.TEST_USER_JWT
describe.skipIf(SKIP)('books nearby', () => {
  it('lists a book within radius', async () => {
    const { token } = await ensureUserAndToken()
    const app = createApp()

    const post = await request(app).post('/api/v1/books')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'TEST::Dune', author: 'Herbert', condition: 'good' })
    expect(post.status).toBe(201)

    const near = await request(app).get('/api/v1/books/nearby?lat=19.0760&lng=72.8777&radius_km=5')
      .set('Authorization', `Bearer ${token}`)
    expect(near.status).toBe(200)
    expect(near.body.data.items.some((i: { title: string }) => i.title === 'TEST::Dune')).toBe(true)
  })
})
