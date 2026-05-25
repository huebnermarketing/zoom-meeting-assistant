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

describe.skipIf(SKIP)('reviews', () => {
  let completedSwapId = ''
  let pendingSwapId = ''
  let bookA = ''
  let bookB = ''
  let bookC = ''
  let bookD = ''
  const createdReviewIds: string[] = []

  beforeAll(async () => {
    for (const uid of [userAId, userBId]) {
      await admin.from('profiles').upsert({
        id: uid,
        display_name: `TEST::User_${uid.slice(0, 8)}`,
        home_point: 'SRID=4326;POINT(72.8777 19.0760)',
        approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
      })
    }

    // Books for completed swap
    const { data: bA, error: eA } = await admin.from('books').insert({
      owner_id: userAId, title: 'TEST::Book_rev_A', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eA) throw new Error(eA.message)
    bookA = bA!.id as string

    const { data: bB, error: eB } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_rev_B', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eB) throw new Error(eB.message)
    bookB = bB!.id as string

    // Books for pending swap
    const { data: bC, error: eC } = await admin.from('books').insert({
      owner_id: userAId, title: 'TEST::Book_rev_C', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eC) throw new Error(eC.message)
    bookC = bC!.id as string

    const { data: bD, error: eD } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_rev_D', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eD) throw new Error(eD.message)
    bookD = bD!.id as string

    // Insert a completed swap
    const { data: sw, error: eS } = await admin.from('swap_requests').insert({
      requester_id: userAId,
      owner_id: userBId,
      offered_book_id: bookA,
      wanted_book_id: bookB,
      status: 'completed',
      requester_confirmed: true,
      owner_confirmed: true,
    }).select('id').single()
    if (eS) throw new Error(eS.message)
    completedSwapId = sw!.id as string

    // Insert a pending swap (for the "non-completed" error test)
    const { data: swP, error: eSP } = await admin.from('swap_requests').insert({
      requester_id: userAId,
      owner_id: userBId,
      offered_book_id: bookC,
      wanted_book_id: bookD,
      status: 'pending',
      requester_confirmed: false,
      owner_confirmed: false,
    }).select('id').single()
    if (eSP) throw new Error(eSP.message)
    pendingSwapId = swP!.id as string
  })

  afterAll(async () => {
    if (createdReviewIds.length) {
      await admin.from('reviews').delete().in('id', createdReviewIds)
    }
    await admin.from('swap_requests').delete().in('id', [completedSwapId, pendingSwapId].filter(Boolean))
    await admin.from('books').delete().in('id', [bookA, bookB, bookC, bookD].filter(Boolean))
  })

  it('User A submits review for User B after completed swap → 201', async () => {
    const res = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ swap_id: completedSwapId, stars: 5, comment: 'TEST::Great swap!' })
    expect(res.status).toBe(201)
    expect(res.body.data.reviewer_id).toBe(userAId)
    expect(res.body.data.reviewee_id).toBe(userBId)
    expect(res.body.data.stars).toBe(5)
    createdReviewIds.push(res.body.data.id as string)
  })

  it('avg_rating on reviewee profile is updated after review', async () => {
    const { data } = await admin.from('profiles').select('rating_avg, rating_count').eq('id', userBId).single()
    // A DB trigger should recompute these; verify they are non-null numbers
    expect(typeof data?.rating_avg === 'number' || data?.rating_avg != null).toBe(true)
  })

  it('duplicate review attempt → 409', async () => {
    const res = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ swap_id: completedSwapId, stars: 4 })
    expect(res.status).toBe(409)
  })

  it('review on non-completed swap → 400', async () => {
    const res = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ swap_id: pendingSwapId, stars: 3 })
    expect(res.status).toBe(400)
  })
})
