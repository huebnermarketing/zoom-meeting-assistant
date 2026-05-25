import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { supabaseAdmin } from '../supabase.js'

export const notificationsRouter = Router()

// ---------------------------------------------------------------------------
// GET /notifications — own notifications, newest first
// ---------------------------------------------------------------------------

notificationsRouter.get('/', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .select('*')
    .eq('user_id', req.user!.id)
    .order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

// ---------------------------------------------------------------------------
// POST /notifications/:id/read — mark a single notification as read
// ---------------------------------------------------------------------------

notificationsRouter.post('/:id/read', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read: true })
    .eq('id', req.params.id)
    .eq('user_id', req.user!.id)
    .select()
    .maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Notification not found')
  return ok(res, data)
}))
