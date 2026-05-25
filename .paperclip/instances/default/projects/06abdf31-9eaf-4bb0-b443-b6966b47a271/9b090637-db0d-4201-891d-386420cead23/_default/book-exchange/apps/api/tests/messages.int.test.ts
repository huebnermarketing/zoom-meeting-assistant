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

describe.skipIf(SKIP)('messages', () => {
  let swapId = ''
  let bookA = ''
  let bookB = ''
  const createdMessageIds: string[] = []

  beforeAll(async () => {
    // Ensure profiles
    for (const uid of [userAId, userBId]) {
      await admin.from('profiles').upsert({
        id: uid,
        display_name: `TEST::User_${uid.slice(0, 8)}`,
        home_point: 'SRID=4326;POINT(72.8777 19.0760)',
        approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
      })
    }

    // Create books
    const { data: bA, error: eA } = await admin.from('books').insert({
      owner_id: userAId, title: 'TEST::Book_msg_A', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eA) throw new Error(eA.message)
    bookA = bA!.id as string

    const { data: bB, error: eB } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_msg_B', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eB) throw new Error(eB.message)
    bookB = bB!.id as string

    // Create an accepted swap
    const { data: sw, error: eS } = await admin.from('swap_requests').insert({
      requester_id: userAId,
      owner_id: userBId,
      offered_book_id: bookA,
      wanted_book_id: bookB,
      status: 'accepted',
      requester_confirmed: false,
      owner_confirmed: false,
    }).select('id').single()
    if (eS) throw new Error(eS.message)
    swapId = sw!.id as string
  })

  afterAll(async () => {
    if (createdMessageIds.length) {
      await admin.from('messages').delete().in('id', createdMessageIds)
    }
    if (swapId) await admin.from('swap_requests').delete().eq('id', swapId)
    await admin.from('books').delete().in('id', [bookA, bookB].filter(Boolean))
  })

  it('POST /swaps/:id/messages on accepted swap → 201', async () => {
    const res = await request(app)
      .post(`/api/v1/swaps/${swapId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'TEST::Hello from User A' })
    expect(res.status).toBe(201)
    expect(res.body.data.body).toBe('TEST::Hello from User A')
    expect(res.body.data.sender_id).toBe(userAId)
    createdMessageIds.push(res.body.data.id as string)
  })

  it('GET /swaps/:id/messages includes sent message', async () => {
    const res = await request(app)
      .get(`/api/v1/swaps/${swapId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.some((m: { body: string }) => m.body === 'TEST::Hello from User A')).toBe(true)
  })

  it('non-participant cannot POST messages → 403', async () => {
    // Create a third user token that is not a participant
    // We use tokenA on a different swap that doesn't exist → 404, so instead
    // we create a fresh user via admin and sign with a crafted JWT.
    // Simplest: create another accepted swap with B as requester and A as owner
    // so neither matches swapId's participants when we use a fresh swap.
    // Actually easiest: use tokenA on a swap where userA is not a participant.
    const { data: bC, error: eC } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_msg_C', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eC) throw new Error(eC.message)
    const bookC = bC!.id as string

    const { data: bD, error: eD } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_msg_D', author: 'TEST::Author',
      condition: 'good', status: 'reserved',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eD) throw new Error(eD.message)
    const bookD = bD!.id as string

    // Swap between B and B is invalid (same person), so instead just use a swap
    // where userA is NOT a participant — we need a third user for that.
    // Simplest approach: the non-participant test uses a swap ID that userA doesn't own.
    // We insert a swap with userB as both sides using admin (bypassing validation).
    const { data: swB, error: eSwB } = await admin.from('swap_requests').insert({
      requester_id: userBId,
      owner_id: userBId,
      offered_book_id: bookC,
      wanted_book_id: bookD,
      status: 'accepted',
      requester_confirmed: false,
      owner_confirmed: false,
    }).select('id').single()
    if (eSwB) throw new Error(eSwB.message)
    const otherSwapId = swB!.id as string

    const res = await request(app)
      .post(`/api/v1/swaps/${otherSwapId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'TEST::Should not work' })
    expect(res.status).toBe(403)

    // cleanup
    await admin.from('swap_requests').delete().eq('id', otherSwapId)
    await admin.from('books').delete().in('id', [bookC, bookD])
  })

  it('cannot POST messages on a pending swap → 403', async () => {
    const { data: bE, error: eE } = await admin.from('books').insert({
      owner_id: userAId, title: 'TEST::Book_msg_E', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eE) throw new Error(eE.message)
    const bookE = bE!.id as string

    const { data: bF, error: eF } = await admin.from('books').insert({
      owner_id: userBId, title: 'TEST::Book_msg_F', author: 'TEST::Author',
      condition: 'good', status: 'available',
      location_point: 'SRID=4326;POINT(72.8777 19.0760)',
    }).select('id').single()
    if (eF) throw new Error(eF.message)
    const bookF = bF!.id as string

    const { data: pendingSwap, error: ePending } = await admin.from('swap_requests').insert({
      requester_id: userAId,
      owner_id: userBId,
      offered_book_id: bookE,
      wanted_book_id: bookF,
      status: 'pending',
      requester_confirmed: false,
      owner_confirmed: false,
    }).select('id').single()
    if (ePending) throw new Error(ePending.message)
    const pendingSwapId = pendingSwap!.id as string

    const res = await request(app)
      .post(`/api/v1/swaps/${pendingSwapId}/messages`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ body: 'TEST::Should not work on pending' })
    expect(res.status).toBe(403)

    // cleanup
    await admin.from('swap_requests').delete().eq('id', pendingSwapId)
    await admin.from('books').delete().in('id', [bookE, bookF])
  })
})
