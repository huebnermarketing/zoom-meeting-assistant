import { Server } from 'socket.io'
import http from 'http'
import { jwtVerify } from 'jose'
import { env } from '../env.js'
import { logger } from '../logger.js'
import { registerSwapRoomHandlers } from './swapRoom.js'
import { pushUnreadNotifications } from './notificationPush.js'

export function createSocketServer(httpServer: http.Server): Server {
  const io = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
    transports: ['websocket', 'polling'],
  })

  const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET)

  // JWT auth middleware
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined
      if (!token) return next(new Error('Unauthorized'))
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] })
      if (!payload.sub) return next(new Error('Unauthorized'))
      socket.data.userId = payload.sub as string
      next()
    } catch {
      next(new Error('Unauthorized'))
    }
  })

  io.on('connection', async (socket) => {
    const userId = socket.data.userId as string
    logger.info({ userId, socketId: socket.id }, 'socket connected')

    // join personal notification room
    await socket.join(`user:${userId}`)

    // push unread notifications on connect
    await pushUnreadNotifications(io, userId)

    // register swap room handlers
    registerSwapRoomHandlers(io, socket)

    socket.on('disconnect', () => {
      logger.info({ userId, socketId: socket.id }, 'socket disconnected')
    })
  })

  return io
}
