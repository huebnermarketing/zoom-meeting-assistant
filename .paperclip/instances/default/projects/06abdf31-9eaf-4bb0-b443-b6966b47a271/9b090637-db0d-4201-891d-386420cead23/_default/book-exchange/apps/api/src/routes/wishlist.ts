import { Router } from 'express'
import { z } from 'zod'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { supabaseAdmin } from '../supabase.js'

export const wishlistRouter = Router()

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const WishlistCreate = z.object({
  title: z.string().min(1).max(200),
  author: z.string().min(1).max(120),
})

// ---------------------------------------------------------------------------
// GET /wishlist — own entries
// ---------------------------------------------------------------------------

wishlistRouter.get('/', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('wishlist')
    .select('*')
    .eq('user_id', req.user!.id)
    .order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

// ---------------------------------------------------------------------------
// POST /wishlist — add entry
// ---------------------------------------------------------------------------

wishlistRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = WishlistCreate.parse(req.body)

  const { data, error } = await supabaseAdmin
    .from('wishlist')
    .insert({
      user_id: req.user!.id,
      title: body.title,
      author: body.author,
    })
    .select()
    .single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data, 201)
}))

// ---------------------------------------------------------------------------
// DELETE /wishlist/:book_key — remove entry by id
// ---------------------------------------------------------------------------

wishlistRouter.delete('/:book_key', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('wishlist')
    .delete()
    .eq('id', req.params.book_key)
    .eq('user_id', req.user!.id)
    .select()
    .maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Wishlist entry not found')
  return ok(res, data)
}))
