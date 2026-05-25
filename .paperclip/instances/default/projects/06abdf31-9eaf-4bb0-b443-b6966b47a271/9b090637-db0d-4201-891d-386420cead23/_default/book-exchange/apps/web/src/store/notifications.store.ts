import { create } from 'zustand'
import { io, type Socket } from 'socket.io-client'
import { supabase } from '../lib/supabase'

export interface AppNotification {
  id: string
  kind: string
  payload: Record<string, unknown>
  read: boolean
  created_at: string
}

interface NotificationsState {
  socket: Socket | null
  notifications: AppNotification[]
  unreadCount: number
  connect: () => Promise<void>
  disconnect: () => void
  addNotification: (n: AppNotification) => void
  setNotifications: (ns: AppNotification[]) => void
  markRead: (id: string) => void
}

export const useNotifications = create<NotificationsState>((set, get) => ({
  socket: null,
  notifications: [],
  unreadCount: 0,

  connect: async () => {
    if (get().socket?.connected) return
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) return

    const socket = io(import.meta.env.VITE_API_BASE_URL?.replace('/api/v1', '') ?? 'http://localhost:8080', {
      auth: { token: session.access_token },
      transports: ['websocket', 'polling'],
    })

    socket.on('notifications', (ns: AppNotification[]) => {
      set({ notifications: ns, unreadCount: ns.filter(n => !n.read).length })
    })

    socket.on('new_notification', (n: AppNotification) => {
      set(s => ({
        notifications: [n, ...s.notifications],
        unreadCount: s.unreadCount + 1,
      }))
    })

    set({ socket })
  },

  disconnect: () => {
    get().socket?.disconnect()
    set({ socket: null, notifications: [], unreadCount: 0 })
  },

  addNotification: (n) => {
    set(s => ({
      notifications: [n, ...s.notifications],
      unreadCount: s.unreadCount + 1,
    }))
  },

  setNotifications: (ns) => {
    set({ notifications: ns, unreadCount: ns.filter(n => !n.read).length })
  },

  markRead: (id) => {
    set(s => ({
      notifications: s.notifications.map(n => n.id === id ? { ...n, read: true } : n),
      unreadCount: Math.max(0, s.unreadCount - 1),
    }))
  },
}))
