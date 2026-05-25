import type { Server } from 'socket.io'
import { supabaseAdmin } from '../supabase.js'

export async function pushUnreadNotifications(io: Server, userId: string): Promise<void> {
  const { data: notifications } = await supabaseAdmin
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .eq('read', false)
    .order('created_at', { ascending: false })
    .limit(50)
  if (notifications && notifications.length > 0) {
    io.to(`user:${userId}`).emit('notifications', notifications)
  }
}
