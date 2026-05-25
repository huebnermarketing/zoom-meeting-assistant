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

async function upsertProfile(userId: string) {
  await admin.from('profiles').upsert({
    id: userId,
    display_name: `TEST::User_${userId.slice(0, 8)}`,
    home_point: 'SRID=4326;POINT(72.8777 19.0760)',
    approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
  })
}

async function insertBook(ownerId: string, title: string) {
  const { data, error } = await admin.from('books').insert({
    owner_id: ownerId,
    title,
    author: `TEST::Author`,
    condition: 'good',
    status: 'available',
    location_point: 'SRID=4326;POINT(72.8777 19.0760)',
  }).select('id').single()
  if (error) throw new Error(`insertBook failed: ${error.message}`)
  return data!.id as string
}

async function insertSwap(params: {
  requesterId: string
  ownerId: string
  offeredBookId: string
  wantedBookId: string
  status?: string
}) {
  const { data, error } = await admin.from('swap_requests').insert({
    requester_id: params.requesterId,
    owner_id: params.ownerId,
    offered_book_id: params.offeredBookId,
    wanted_book_id: params.wantedBookId,
    status: params.status ?? 'pending',
    requester_confirmed: false,
    owner_confirmed: false,
  }).select('id').single()
  if (error) throw new Error(`insertSwap failed: ${error.message}`)
  return data!.id as string
}

// ---------------------------------------------------------------------------
// Lifecycle: pending → accepted → completed
// ---------------------------------------------------------------------------

describe.skipIf(SKIP)('swaps: pending → accepted → completed', () => {
  let swapId = ''
  let bookA = ''
  let bookB = ''

  beforeAll(async () => {
    await upsertProfile(userAId)
    await upsertProfile(userBId)
    bookA = await insertBook(userAId, 'TEST::Book_lc_A')
    bookB = await insertBook(userBId, 'TEST::Book_lc_B')
  })

  afterAll(async () => {
    if (swapId) await admin.from('swap_requests').delete().eq('id', swapId)
    await admin.from('books').delete().in('id', [bookA, bookB].filter(Boolean))
  })

  it('POST /swaps → 201, status=pending', async () => {
    const res = await request(app)
      .post('/api/v1/swaps')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ offered_book_id: bookA, wanted_book_id: bookB })
    expect(res.status).toBe(201)
    expect(res.body.data.status).toBe('pending')
    swapId = res.body.data.id as string

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('pending')
  })

  it('POST /swaps/:id/accept (owner) → status=accepted', async () => {
    const res = await request(app)
      .post(`/api/v1/swaps/${swapId}/accept`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('accepted')

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('accepted')
  })

  it('POST /swaps/:id/complete (both parties) → status=completed', async () => {
    const resA = await request(app)
      .post(`/api/v1/swaps/${swapId}/complete`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(resA.status).toBe(200)

    const resB = await request(app)
      .post(`/api/v1/swaps/${swapId}/complete`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(resB.status).toBe(200)
    expect(resB.body.data.status).toBe('completed')

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('completed')
  })
})

// ---------------------------------------------------------------------------
// Decline flow
// ---------------------------------------------------------------------------

describe.skipIf(SKIP)('swaps: decline flow', () => {
  let swapId = ''
  let bookA = ''
  let bookB = ''

  beforeAll(async () => {
    await upsertProfile(userAId)
    await upsertProfile(userBId)
    bookA = await insertBook(userAId, 'TEST::Book_dec_A')
    bookB = await insertBook(userBId, 'TEST::Book_dec_B')
    swapId = await insertSwap({ requesterId: userAId, ownerId: userBId, offeredBookId: bookA, wantedBookId: bookB })
  })

  afterAll(async () => {
    if (swapId) await admin.from('swap_requests').delete().eq('id', swapId)
    await admin.from('books').delete().in('id', [bookA, bookB].filter(Boolean))
  })

  it('POST /swaps/:id/decline (owner) → status=declined', async () => {
    const res = await request(app)
      .post(`/api/v1/swaps/${swapId}/decline`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('declined')

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('declined')
  })
})

// ---------------------------------------------------------------------------
// Cancel while pending (requester cancels)
// ---------------------------------------------------------------------------

describe.skipIf(SKIP)('swaps: cancel pending swap', () => {
  let swapId = ''
  let bookA = ''
  let bookB = ''

  beforeAll(async () => {
    await upsertProfile(userAId)
    await upsertProfile(userBId)
    bookA = await insertBook(userAId, 'TEST::Book_cp_A')
    bookB = await insertBook(userBId, 'TEST::Book_cp_B')
    swapId = await insertSwap({ requesterId: userAId, ownerId: userBId, offeredBookId: bookA, wantedBookId: bookB })
  })

  afterAll(async () => {
    if (swapId) await admin.from('swap_requests').delete().eq('id', swapId)
    await admin.from('books').delete().in('id', [bookA, bookB].filter(Boolean))
  })

  it('requester cancels pending swap → status=cancelled', async () => {
    const res = await request(app)
      .post(`/api/v1/swaps/${swapId}/cancel`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('cancelled')

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('cancelled')
  })
})

// ---------------------------------------------------------------------------
// Cancel while accepted (owner cancels)
// ---------------------------------------------------------------------------

describe.skipIf(SKIP)('swaps: cancel accepted swap', () => {
  let swapId = ''
  let bookA = ''
  let bookB = ''

  beforeAll(async () => {
    await upsertProfile(userAId)
    await upsertProfile(userBId)
    bookA = await insertBook(userAId, 'TEST::Book_ca_A')
    bookB = await insertBook(userBId, 'TEST::Book_ca_B')
    swapId = await insertSwap({
      requesterId: userAId,
      ownerId: userBId,
      offeredBookId: bookA,
      wantedBookId: bookB,
      status: 'accepted',
    })
  })

  afterAll(async () => {
    if (swapId) await admin.from('swap_requests').delete().eq('id', swapId)
    await admin.from('books').delete().in('id', [bookA, bookB].filter(Boolean))
  })

  it('owner cancels accepted swap → status=cancelled', async () => {
    const res = await request(app)
      .post(`/api/v1/swaps/${swapId}/cancel`)
      .set('Authorization', `Bearer ${tokenB}`)
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('cancelled')

    const { data } = await admin.from('swap_requests').select('status').eq('id', swapId).single()
    expect(data?.status).toBe('cancelled')
  })
})
