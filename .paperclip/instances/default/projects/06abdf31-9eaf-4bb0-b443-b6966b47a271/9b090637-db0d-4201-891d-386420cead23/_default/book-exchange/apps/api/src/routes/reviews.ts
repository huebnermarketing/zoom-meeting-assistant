import { Router } from 'express'
import { z } from 'zod'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { supabaseAdmin } from '../supabase.js'

export const reviewsRouter = Router()

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ReviewCreate = z.object({
  swap_id: z.string().uuid(),
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
})

// ---------------------------------------------------------------------------
// POST /reviews — create a review
// ---------------------------------------------------------------------------

reviewsRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = ReviewCreate.parse(req.body)
  const userId = req.user!.id

  // Load the swap
  const { data: swap, error: swapErr } = await supabaseAdmin
    .from('swap_requests')
    .select('id, requester_id, owner_id, status')
    .eq('id', body.swap_id)
    .maybeSingle()
  if (swapErr) throw ApiError.validation(swapErr.message)
  if (!swap) throw ApiError.notFound('Swap not found')

  // Must be a participant
  if (swap.requester_id !== userId && swap.owner_id !== userId) {
    throw ApiError.forbidden('You are not a participant in this swap')
  }

  // Swap must be completed
  if (swap.status !== 'completed') {
    throw ApiError.validation('Can only review a completed swap')
  }

  // The reviewee is the other party
  const revieweeId = userId === swap.requester_id ? swap.owner_id : swap.requester_id

  // Check for existing review by this user for this swap
  const { data: existing } = await supabaseAdmin
    .from('reviews')
    .select('id')
    .eq('swap_id', body.swap_id)
    .eq('reviewer_id', userId)
    .maybeSingle()
  if (existing) throw ApiError.conflict('You have already reviewed this swap')

  const { data: review, error: insErr } = await supabaseAdmin
    .from('reviews')
    .insert({
      swap_id: body.swap_id,
      reviewer_id: userId,
      reviewee_id: revieweeId,
      stars: body.stars,
      comment: body.comment ?? null,
    })
    .select()
    .single()
  if (insErr) throw ApiError.validation(insErr.message)

  return ok(res, review, 201)
}))

// ---------------------------------------------------------------------------
// GET /reviews/user/:id — reviews for a specific user (reviewee)
// ---------------------------------------------------------------------------

reviewsRouter.get('/user/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('reviews')
    .select('*, reviewer:profiles!reviewer_id(id, display_name, avatar_url)')
    .eq('reviewee_id', req.params.id)
    .order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))
