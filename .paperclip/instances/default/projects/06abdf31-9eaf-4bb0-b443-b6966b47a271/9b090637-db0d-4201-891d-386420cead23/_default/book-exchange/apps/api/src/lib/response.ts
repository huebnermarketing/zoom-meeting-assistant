import type { Response } from 'express'

export type ApiOk<T> = { ok: true; data: T }
export type ApiErr = { ok: false; error: { code: string; message: string } }

export function ok<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ ok: true, data } satisfies ApiOk<T>)
}

export class ApiError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message)
  }
  static notFound(msg = 'Not found') { return new ApiError('NOT_FOUND', 404, msg) }
  static forbidden(msg = 'Forbidden') { return new ApiError('FORBIDDEN', 403, msg) }
  static validation(msg: string) { return new ApiError('VALIDATION', 400, msg) }
  static authRequired() { return new ApiError('AUTH_REQUIRED', 401, 'Auth required') }
  static conflict(msg: string) { return new ApiError('CONFLICT', 409, msg) }
}
