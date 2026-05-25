import type { Server, Socket } from 'socket.io'
import { supabaseAdmin } from '../supabase.js'
import { logger } from '../logger.js'
import { checkMsgRateLimit, clearMsgRateLimitForUser } from '../lib/msgRateLimit.js'

export function registerSwapRoomHandlers(io: Server, socket: Socket): void {
  const userId = socket.data.userId as string

  // E2: join_swap
  socket.on('join_swap', async (swapId: string) => {
    try {
      const { data: swap } = await supabaseAdmin
        .from('swap_requests')
        .select('id, requester_id, owner_id, status')
        .eq('id', swapId)
        .single()
      if (!swap) return socket.emit('error', { message: 'Swap not found' })
      if (swap.requester_id !== userId && swap.owner_id !== userId)
        return socket.emit('error', { message: 'Not a participant' })
      if (swap.status !== 'accepted')
        return socket.emit('error', { message: 'Swap not accepted' })
      await socket.join(`swap:${swapId}`)
      socket.emit('joined_swap', { swapId })
    } catch (err) {
      logger.error({ err }, 'join_swap error')
      socket.emit('error', { message: 'Internal error' })
    }
  })

  // E3: send_message — persist + broadcast, rate limit 30/min per swap per user
  socket.on('send_message', async ({ swapId, body }: { swapId: string; body: string }) => {
    try {
      const rateLimitKey = `${userId}:${swapId}`
      if (!checkMsgRateLimit(rateLimitKey)) {
        return socket.emit('error', { message: 'Rate limit: 30 messages per minute' })
      }
      if (!body || body.trim().length === 0)
        return socket.emit('error', { message: 'Message body required' })
      if (body.length > 2000)
        return socket.emit('error', { message: 'Message too long' })

      // verify participant and accepted status
      const { data: swap } = await supabaseAdmin
        .from('swap_requests')
        .select('requester_id, owner_id, status')
        .eq('id', swapId)
        .single()
      if (!swap) return socket.emit('error', { message: 'Swap not found' })
      if (swap.requester_id !== userId && swap.owner_id !== userId)
        return socket.emit('error', { message: 'Not a participant' })
      if (swap.status !== 'accepted')
        return socket.emit('error', { message: 'Swap not accepted' })

      const { data: msg, error } = await supabaseAdmin
        .from('messages')
        .insert({ swap_id: swapId, sender_id: userId, body: body.trim() })
        .select()
        .single()
      if (error || !msg) return socket.emit('error', { message: 'Failed to save message' })

      io.to(`swap:${swapId}`).emit('message', msg)
    } catch (err) {
      logger.error({ err }, 'send_message error')
      socket.emit('error', { message: 'Internal error' })
    }
  })

  // E4: typing — broadcast to room, no persist
  // Auth check: verify sender is a participant of the swap before broadcasting.
  socket.on('typing', async ({ swapId }: { swapId: string }) => {
    try {
      const { data: swap } = await supabaseAdmin
        .from('swap_requests')
        .select('requester_id, owner_id')
        .eq('id', swapId)
        .single()
      if (!swap) return
      if (swap.requester_id !== userId && swap.owner_id !== userId) return
      socket.to(`swap:${swapId}`).emit('typing', { userId, swapId })
    } catch (err) {
      logger.error({ err }, 'typing error')
    }
  })

  // Clean up rate-limit entries for this user on disconnect to prevent unbounded map growth.
  socket.on('disconnect', () => {
    clearMsgRateLimitForUser(userId)
  })
}
