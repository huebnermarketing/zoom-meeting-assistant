import { Router } from 'express'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { transitionSwap } from '../lib/swapMachine.js'
import { supabaseAdmin } from '../supabase.js'
import type { Server as IoServer } from 'socket.io'

export const swapsRouter = Router()

export const createSwapLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many swap requests. Try again in an hour.' } },
})

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const SwapCreate = z.object({
  offered_book_id: z.string().uuid(),
  wanted_book_id: z.string().uuid(),
})

const SwapListQuery = z.object({
  role: z.enum(['requester', 'owner']).optional(),
  status: z.enum(['pending', 'accepted', 'completed']).optional(),
})

// ---------------------------------------------------------------------------
// Helper: fetch a swap and assert the user is a participant
// ---------------------------------------------------------------------------

async function getSwapOrThrow(swapId: string) {
  const { data, error } = await supabaseAdmin
    .from('swap_requests')
    .select('*')
    .eq('id', swapId)
    .maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Swap not found')
  return data as {
    id: string
    requester_id: string
    owner_id: string
    offered_book_id: string
    wanted_book_id: string
    status: string
    requester_confirmed: boolean
    owner_confirmed: boolean
    created_at: string
    updated_at: string
  }
}

async function assertParticipant(swap: { requester_id: string; owner_id: string }, userId: string) {
  if (swap.requester_id !== userId && swap.owner_id !== userId) {
    throw ApiError.forbidden('You are not a participant in this swap')
  }
}

// ---------------------------------------------------------------------------
// POST /swaps — create swap request
// ---------------------------------------------------------------------------

swapsRouter.post('/', requireUser, createSwapLimiter, asyncH(async (req, res) => {
  const body = SwapCreate.parse(req.body)
  const userId = req.user!.id

  // Validate offered book belongs to requester and is available
  const { data: offeredBook, error: offErr } = await supabaseAdmin
    .from('books')
    .select('id, owner_id, status')
    .eq('id', body.offered_book_id)
    .maybeSingle()
  if (offErr) throw ApiError.validation(offErr.message)
  if (!offeredBook) throw ApiError.notFound('Offered book not found')
  if (offeredBook.owner_id !== userId) throw ApiError.forbidden('Offered book does not belong to you')
  if (offeredBook.status !== 'available') throw ApiError.validation('Offered book is not available')

  // Validate wanted book is available and not owned by requester
  const { data: wantedBook, error: wantErr } = await supabaseAdmin
    .from('books')
    .select('id, owner_id, status')
    .eq('id', body.wanted_book_id)
    .maybeSingle()
  if (wantErr) throw ApiError.validation(wantErr.message)
  if (!wantedBook) throw ApiError.notFound('Wanted book not found')
  if (wantedBook.owner_id === userId) throw ApiError.forbidden('You cannot request your own book')
  if (wantedBook.status !== 'available') throw ApiError.validation('Wanted book is not available')

  const ownerId = wantedBook.owner_id as string

  // Create the swap
  const { data: swap, error: swapErr } = await supabaseAdmin
    .from('swap_requests')
    .insert({
      requester_id: userId,
      owner_id: ownerId,
      offered_book_id: body.offered_book_id,
      wanted_book_id: body.wanted_book_id,
      status: 'pending',
      requester_confirmed: false,
      owner_confirmed: false,
    })
    .select()
    .single()
  if (swapErr) throw ApiError.validation(swapErr.message)

  // Notify the book owner and push real-time event
  const { data: notif } = await supabaseAdmin.from('notifications').insert({
    user_id: ownerId,
    kind: 'swap_update',
    payload: { swap_id: swap.id, action: 'requested' },
    read: false,
  }).select().single()

  const io = req.app.get('io') as IoServer | undefined
  if (notif) io?.to(`user:${ownerId}`).emit('notification', notif)

  return ok(res, swap, 201)
}))

// ---------------------------------------------------------------------------
// GET /swaps — list swaps for current user
// ---------------------------------------------------------------------------

swapsRouter.get('/', requireUser, asyncH(async (req, res) => {
  const q = SwapListQuery.parse(req.query)
  const userId = req.user!.id

  let query = supabaseAdmin
    .from('swap_requests')
    .select('*, offered_book:books!offered_book_id(id, title, author, photo_url), wanted_book:books!wanted_book_id(id, title, author, photo_url)')
    .order('created_at', { ascending: false })

  if (q.role === 'requester') {
    query = query.eq('requester_id', userId)
  } else if (q.role === 'owner') {
    query = query.eq('owner_id', userId)
  } else {
    query = query.or(`requester_id.eq.${userId},owner_id.eq.${userId}`)
  }

  if (q.status) {
    query = query.eq('status', q.status)
  }

  const { data, error } = await query
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

// ---------------------------------------------------------------------------
// GET /swaps/:id — single swap
// ---------------------------------------------------------------------------

swapsRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapOrThrow(req.params['id']!)
  await assertParticipant(swap, req.user!.id)
  return ok(res, swap)
}))

// ---------------------------------------------------------------------------
// POST /swaps/:id/accept — owner only
// ---------------------------------------------------------------------------

swapsRouter.post('/:id/accept', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapOrThrow(req.params['id']!)
  const userId = req.user!.id

  transitionSwap(
    swap.status as 'pending',
    'accept',
    userId,
    swap.requester_id,
    swap.owner_id,
  )

  const { data: updated, error } = await supabaseAdmin
    .from('swap_requests')
    .update({ status: 'accepted' })
    .eq('id', swap.id)
    .select()
    .single()
  if (error) throw ApiError.validation(error.message)

  // Set both books to 'reserved'
  await supabaseAdmin.from('books').update({ status: 'reserved' }).in('id', [swap.offered_book_id, swap.wanted_book_id])

  // Notify requester
  await supabaseAdmin.from('notifications').insert({
    user_id: swap.requester_id,
    kind: 'swap_update',
    payload: { swap_id: swap.id, action: 'accepted' },
    read: false,
  })

  // Emit via Socket.IO
  const io = req.app.get('io') as IoServer | undefined
  io?.to(`swap:${swap.id}`).emit('swap_update', updated)

  return ok(res, updated)
}))

// ---------------------------------------------------------------------------
// POST /swaps/:id/decline — owner only
// ---------------------------------------------------------------------------

swapsRouter.post('/:id/decline', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapOrThrow(req.params['id']!)
  const userId = req.user!.id

  transitionSwap(
    swap.status as 'pending',
    'decline',
    userId,
    swap.requester_id,
    swap.owner_id,
  )

  const { data: updated, error } = await supabaseAdmin
    .from('swap_requests')
    .update({ status: 'declined' })
    .eq('id', swap.id)
    .select()
    .single()
  if (error) throw ApiError.validation(error.message)

  // Return both books to available
  await supabaseAdmin.from('books').update({ status: 'available' }).in('id', [swap.offered_book_id, swap.wanted_book_id])

  // Notify requester
  await supabaseAdmin.from('notifications').insert({
    user_id: swap.requester_id,
    kind: 'swap_update',
    payload: { swap_id: swap.id, action: 'declined' },
    read: false,
  })

  return ok(res, updated)
}))

// ---------------------------------------------------------------------------
// POST /swaps/:id/cancel — requester while pending, either party while accepted
// ---------------------------------------------------------------------------

swapsRouter.post('/:id/cancel', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapOrThrow(req.params['id']!)
  const userId = req.user!.id

  transitionSwap(
    swap.status as 'pending' | 'accepted',
    'cancel',
    userId,
    swap.requester_id,
    swap.owner_id,
  )

  const { data: updated, error } = await supabaseAdmin
    .from('swap_requests')
    .update({ status: 'cancelled' })
    .eq('id', swap.id)
    .select()
    .single()
  if (error) throw ApiError.validation(error.message)

  // Return both books to available
  await supabaseAdmin.from('books').update({ status: 'available' }).in('id', [swap.offered_book_id, swap.wanted_book_id])

  // Notify the other party
  const otherUserId = userId === swap.requester_id ? swap.owner_id : swap.requester_id
  await supabaseAdmin.from('notifications').insert({
    user_id: otherUserId,
    kind: 'swap_update',
    payload: { swap_id: swap.id, action: 'cancelled' },
    read: false,
  })

  return ok(res, updated)
}))

// ---------------------------------------------------------------------------
// POST /swaps/:id/complete — set confirmed flag; auto-complete when both set
// ---------------------------------------------------------------------------

swapsRouter.post('/:id/complete', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapOrThrow(req.params['id']!)
  const userId = req.user!.id

  // Validates actor is a participant and swap is accepted
  transitionSwap(
    swap.status as 'accepted',
    'confirm',
    userId,
    swap.requester_id,
    swap.owner_id,
  )

  const isRequester = userId === swap.requester_id
  const flagField = isRequester ? 'requester_confirmed' : 'owner_confirmed'

  // Update own confirmed flag
  const { data: afterFlag, error: flagErr } = await supabaseAdmin
    .from('swap_requests')
    .update({ [flagField]: true })
    .eq('id', swap.id)
    .select()
    .single()
  if (flagErr) throw ApiError.validation(flagErr.message)

  // Use afterFlag (freshly-updated row) to avoid race condition where both
  // parties call /complete simultaneously and each reads stale flags.
  const bothConfirmed = afterFlag.requester_confirmed && afterFlag.owner_confirmed

  let finalSwap = afterFlag

  if (bothConfirmed) {
    const { data: completed, error: compErr } = await supabaseAdmin
      .from('swap_requests')
      .update({ status: 'completed' })
      .eq('id', swap.id)
      .select()
      .single()
    if (compErr) throw ApiError.validation(compErr.message)
    finalSwap = completed

    // Set both books to 'swapped'
    await supabaseAdmin.from('books').update({ status: 'swapped' }).in('id', [swap.offered_book_id, swap.wanted_book_id])
  }

  // Notify the other party
  const otherUserId = isRequester ? swap.owner_id : swap.requester_id
  await supabaseAdmin.from('notifications').insert({
    user_id: otherUserId,
    kind: 'swap_update',
    payload: { swap_id: swap.id, action: bothConfirmed ? 'completed' : 'confirmed' },
    read: false,
  })

  // Emit via Socket.IO
  const io = req.app.get('io') as IoServer | undefined
  io?.to(`swap:${swap.id}`).emit('swap_update', finalSwap)

  return ok(res, finalSwap)
}))
