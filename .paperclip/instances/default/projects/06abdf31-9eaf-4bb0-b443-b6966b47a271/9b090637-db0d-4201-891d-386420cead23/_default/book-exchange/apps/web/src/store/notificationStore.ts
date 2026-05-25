import { create } from 'zustand'
import type { Notification } from '../types'

interface NotificationState {
  notifications: Notification[]
  unreadCount: number
  setNotifications: (notifs: Notification[]) => void
  markRead: (id: string) => void
  addNotification: (notif: Notification) => void
}

export const useNotificationStore = create<NotificationState>(set => ({
  notifications: [],
  unreadCount: 0,
  setNotifications: notifs => set({
    notifications: notifs,
    unreadCount: notifs.filter(n => !n.read).length,
  }),
  markRead: id => set(state => {
    const notifications = state.notifications.map(n =>
      n.id === id ? { ...n, read: true } : n,
    )
    return { notifications, unreadCount: notifications.filter(n => !n.read).length }
  }),
  addNotification: notif => set(state => ({
    notifications: [notif, ...state.notifications],
    unreadCount: notif.read ? state.unreadCount : state.unreadCount + 1,
  })),
}))
