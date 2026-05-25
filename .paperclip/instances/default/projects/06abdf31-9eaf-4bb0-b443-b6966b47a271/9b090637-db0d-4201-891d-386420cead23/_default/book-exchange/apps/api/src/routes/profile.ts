import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { ProfileInit, ProfilePatch } from '../schemas/profile.js'
import { supabaseAdmin } from '../supabase.js'
import { jitterPoint } from '../lib/geo.js'

export const profileRouter = Router()

profileRouter.post('/init', requireUser, asyncH(async (req, res) => {
  const body = ProfileInit.parse(req.body)
  const approx = jitterPoint({ lat: body.lat, lng: body.lng }, 250, 500)
  const { data, error } = await supabaseAdmin.from('profiles').upsert({
    id: req.user!.id,
    display_name: body.display_name,
    city: body.city,
    home_point: `SRID=4326;POINT(${body.lng} ${body.lat})`,
    approx_point: `SRID=4326;POINT(${approx.lng} ${approx.lat})`,
  }, { onConflict: 'id' }).select('id, display_name, city, avatar_url, rating_avg, rating_count').single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

profileRouter.get('/me', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, display_name, city, avatar_url, rating_avg, rating_count, created_at')
    .eq('id', req.user!.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Profile not found')
  return ok(res, data)
}))

profileRouter.patch('/me', requireUser, asyncH(async (req, res) => {
  const body = ProfilePatch.parse(req.body)
  const { data, error } = await supabaseAdmin.from('profiles').update(body).eq('id', req.user!.id)
    .select('id, display_name, city, avatar_url, rating_avg, rating_count').single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

profileRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, display_name, city, avatar_url, rating_avg, rating_count')
    .eq('id', req.params.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Profile not found')
  return ok(res, data)
}))
