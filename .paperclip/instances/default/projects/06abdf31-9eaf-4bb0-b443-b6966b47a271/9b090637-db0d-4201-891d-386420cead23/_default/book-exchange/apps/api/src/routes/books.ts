import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { BookCreate, BookPatch, NearbyQuery } from '../schemas/book.js'
import { supabaseAdmin } from '../supabase.js'

export const booksRouter = Router()
const PAGE_SIZE = 20

booksRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = BookCreate.parse(req.body)
  const { data: profile, error: pErr } = await supabaseAdmin
    .from('profiles').select('approx_point').eq('id', req.user!.id).single()
  if (pErr || !profile) throw ApiError.validation('Complete onboarding first')

  const { data, error } = await supabaseAdmin.from('books').insert({
    owner_id: req.user!.id,
    title: body.title,
    author: body.author,
    genre: body.genre,
    condition: body.condition,
    description: body.description,
    photo_url: body.photo_url,
    location_point: profile.approx_point,
  }).select().single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data, 201)
}))

booksRouter.get('/nearby', requireUser, asyncH(async (req, res) => {
  const q = NearbyQuery.parse(req.query)
  const offset = (q.page - 1) * PAGE_SIZE
  const { data, error } = await supabaseAdmin.rpc('books_nearby', {
    p_lat: q.lat, p_lng: q.lng, p_radius_m: q.radius_km * 1000,
    p_genre: q.genre ?? null, p_q: q.q ?? null, p_limit: PAGE_SIZE, p_offset: offset,
  })
  if (error) throw ApiError.validation(error.message)
  return ok(res, { items: data, page: q.page, page_size: PAGE_SIZE })
}))

booksRouter.get('/mine', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').select('*').eq('owner_id', req.user!.id).order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

booksRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').select('*, owner:profiles!owner_id(id, display_name, rating_avg, rating_count)')
    .eq('id', req.params.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found')
  return ok(res, data)
}))

booksRouter.patch('/:id', requireUser, asyncH(async (req, res) => {
  const body = BookPatch.parse(req.body)
  const { data, error } = await supabaseAdmin
    .from('books').update(body).eq('id', req.params.id).eq('owner_id', req.user!.id).select().maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found or not yours')
  return ok(res, data)
}))

booksRouter.delete('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').update({ status: 'removed' }).eq('id', req.params.id).eq('owner_id', req.user!.id).select().maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found or not yours')
  return ok(res, data)
}))
