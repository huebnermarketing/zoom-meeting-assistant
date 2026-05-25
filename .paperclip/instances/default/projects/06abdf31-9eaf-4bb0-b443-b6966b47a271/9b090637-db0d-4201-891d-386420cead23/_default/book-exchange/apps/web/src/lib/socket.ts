import { io, Socket } from 'socket.io-client'
import { supabase } from './supabase'

let socket: Socket | null = null

function socketUrl(): string {
  const base = import.meta.env.VITE_API_BASE_URL as string
  return base.replace(/\/api\/v1\/?$/, '')
}

export async function connectSocket(): Promise<Socket> {
  if (socket?.connected) return socket

  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token ?? ''

  if (socket) {
    socket.auth = { token }
    socket.connect()
    return socket
  }

  socket = io(socketUrl(), {
    transports: ['websocket', 'polling'],
    auth: { token },
    autoConnect: false,
  })
  socket.connect()
  return socket
}

export function getSocket(): Socket | null {
  return socket
}

export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners()
    socket.disconnect()
    socket = null
  }
}
