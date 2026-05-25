import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { admin } from './setup.js'

const SKIP = !process.env.TEST_USER_JWT || !process.env.TEST_USER_B_JWT

const tokenA = process.env.TEST_USER_JWT ?? ''
const userAId = process.env.TEST_USER_ID ?? ''
const tokenB = process.env.TEST_USER_B_JWT ?? ''
const userBId = process.env.TEST_USER_B_ID ?? ''

const app = createApp()

const WISHLIST_TITLE = 'TEST::WishlistBook'
const WISHLIST_AUTHOR = 'TEST::WishlistAuthor'

describe.skipIf(SKIP)('wishlist', () => {
  let wishlistEntryId = ''
  let createdBookId = ''

  beforeAll(async () => {
    // Ensure profiles exist (needed if creating books via API)
    for (const uid of [userAId, userBId]) {
      await admin.from('profiles').upsert({
        id: uid,
        display_name: `TEST::User_${uid.slice(0, 8)}`,
        home_point: 'SRID=4326;POINT(72.8777 19.0760)',
        approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
      })
    }
    // Clean up any leftover wishlist entries from prior runs
    await admin.from('wishlist').delete().ilike('title', 'TEST::%')
  })

  afterAll(async () => {
    await admin.from('wishlist').delete().ilike('title', 'TEST::%')
    if (createdBookId) {
      await admin.from('books').delete().eq('id', createdBookId)
    }
  })

  it('POST /wishlist adds entry → 201', async () => {
    const res = await request(app)
      .post('/api/v1/wishlist')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: WISHLIST_TITLE, author: WISHLIST_AUTHOR })
    expect(res.status).toBe(201)
    expect(res.body.data.title).toBe(WISHLIST_TITLE)
    expect(res.body.data.user_id).toBe(userBId)
    wishlistEntryId = res.body.data.id as string
  })

  it('GET /wishlist returns the added entry', async () => {
    const res = await request(app)
      .get('/api/v1/wishlist')
      .set('Authorization', `Bearer ${tokenB}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    const found = res.body.data.some(
      (e: { title: string; author: string }) =>
        e.title === WISHLIST_TITLE && e.author === WISHLIST_AUTHOR,
    )
    expect(found).toBe(true)
  })

  it('creating a book listing that matches the wishlist entry → wishlist_match notification for wishlist owner', async () => {
    // User A creates a book with the same title+author that User B wishlisted
    const res = await request(app)
      .post('/api/v1/books')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: WISHLIST_TITLE, author: WISHLIST_AUTHOR, condition: 'good' })
    expect(res.status).toBe(201)
    createdBookId = res.body.data.id as string

    // Allow a moment for any DB trigger to fire
    await new Promise((r) => setTimeout(r, 500))

    // A wishlist_match notification should have been created for User B
    const { data: notifs } = await admin
      .from('notifications')
      .select('*')
      .eq('user_id', userBId)
      .eq('kind', 'wishlist_match')
      .order('created_at', { ascending: false })
      .limit(5)

    const matched = notifs?.some(
      (n: { payload: { title?: string } }) => n.payload?.title === WISHLIST_TITLE,
    )
    expect(matched).toBe(true)
  })

  it('DELETE /wishlist/:id removes the entry → 200 and entry is gone', async () => {
    const res = await request(app)
      .delete(`/api/v1/wishlist/${wishlistEntryId}`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(res.status).toBe(200)

    // Verify it's gone
    const getRes = await request(app)
      .get('/api/v1/wishlist')
      .set('Authorization', `Bearer ${tokenB}`)
    const stillPresent = getRes.body.data.some(
      (e: { id: string }) => e.id === wishlistEntryId,
    )
    expect(stillPresent).toBe(false)
  })
})
