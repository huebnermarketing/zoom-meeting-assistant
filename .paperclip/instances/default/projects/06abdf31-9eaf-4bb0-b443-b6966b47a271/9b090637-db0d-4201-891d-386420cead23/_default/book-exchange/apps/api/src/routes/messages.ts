import { Router } from 'express'
import { z } from 'zod'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { supabaseAdmin } from '../supabase.js'
import type { Server as IoServer } from 'socket.io'

export const messagesRouter = Router({ mergeParams: true })

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const MessagesQuery = z.object({
  before: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
})

const MessageCreate = z.object({
  body: z.string().min(1).max(2000),
})

// ---------------------------------------------------------------------------
// Helper: load swap and assert actor is a participant
// ---------------------------------------------------------------------------

async function getSwapParticipant(swapId: string, userId: string) {
  const { data, error } = await supabaseAdmin
    .from('swap_requests')
    .select('id, requester_id, owner_id, status')
    .eq('id', swapId)
    .maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Swap not found')
  if (data.requester_id !== userId && data.owner_id !== userId) {
    throw ApiError.forbidden('You are not a participant in this swap')
  }
  return data as { id: string; requester_id: string; owner_id: string; status: string }
}

// ---------------------------------------------------------------------------
// GET /swaps/:id/messages — paginated, participants only
// ---------------------------------------------------------------------------

// Router is mounted at /api/v1/swaps so the full path is /api/v1/swaps/:id/messages
export const messagesRouterScoped = Router()

messagesRouterScoped.get('/:id/messages', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapParticipant(req.params['id']!, req.user!.id)

  if (swap.status !== 'accepted' && swap.status !== 'completed') {
    throw ApiError.forbidden('Messages are only available for accepted or completed swaps')
  }

  const q = MessagesQuery.parse(req.query)

  let query = supabaseAdmin
    .from('messages')
    .select('*')
    .eq('swap_id', swap.id)
    .order('created_at', { ascending: false })
    .limit(q.limit)

  if (q.before) {
    // Fetch the created_at for the cursor message to paginate by timestamp
    const { data: cursor } = await supabaseAdmin
      .from('messages')
      .select('created_at')
      .eq('id', q.before)
      .maybeSingle()
    if (cursor) {
      query = query.lt('created_at', cursor.created_at)
    }
  }

  const { data, error } = await query
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

// ---------------------------------------------------------------------------
// POST /swaps/:id/messages — persist + broadcast
// ---------------------------------------------------------------------------

messagesRouterScoped.post('/:id/messages', requireUser, asyncH(async (req, res) => {
  const swap = await getSwapParticipant(req.params['id']!, req.user!.id)

  if (swap.status !== 'accepted') {
    throw ApiError.forbidden('Can only send messages on an accepted swap')
  }

  const body = MessageCreate.parse(req.body)

  const { data: msg, error } = await supabaseAdmin
    .from('messages')
    .insert({
      swap_id: swap.id,
      sender_id: req.user!.id,
      body: body.body,
    })
    .select()
    .single()
  if (error) throw ApiError.validation(error.message)

  // Broadcast to swap room
  const io = req.app.get('io') as IoServer | undefined
  io?.to(`swap:${swap.id}`).emit('message', msg)

  return ok(res, msg, 201)
}))
