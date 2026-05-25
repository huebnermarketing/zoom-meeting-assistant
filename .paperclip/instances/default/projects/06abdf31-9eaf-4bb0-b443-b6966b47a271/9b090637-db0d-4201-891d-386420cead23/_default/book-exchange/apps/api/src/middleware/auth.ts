import type { RequestHandler } from 'express'
import { jwtVerify } from 'jose'
import { env } from '../env.js'
import { ApiError } from '../lib/response.js'

declare module 'express-serve-static-core' {
  interface Request { user?: { id: string; email?: string } }
}

const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET)

export const requireUser: RequestHandler = async (req, res, next) => {
  try {
    const auth = req.headers.authorization
    if (!auth?.startsWith('Bearer ')) throw ApiError.authRequired()
    const token = auth.slice(7)
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] })
    if (!payload.sub) throw ApiError.authRequired()
    req.user = { id: payload.sub as string, email: payload.email as string | undefined }
    next()
  } catch (e) {
    const err = e instanceof ApiError ? e : ApiError.authRequired()
    res.status(err.status).json({ ok: false, error: { code: err.code, message: err.message } })
  }
}
