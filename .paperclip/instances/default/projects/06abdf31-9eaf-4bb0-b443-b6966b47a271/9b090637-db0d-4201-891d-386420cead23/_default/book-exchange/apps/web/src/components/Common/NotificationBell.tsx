import { useEffect, useRef, useState } from 'react'
import { http, call } from '../../lib/api'
import { useNotificationStore } from '../../store/notificationStore'
import type { Notification } from '../../types'

export function NotificationBell() {
  const { notifications, unreadCount, markRead, setNotifications } = useNotificationStore()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  async function handleOpen() {
    if (!open) {
      try {
        const ns = await call<Notification[]>(http.get('/notifications'))
        setNotifications(ns)
      } catch { /* ignore */ }
    }
    setOpen(o => !o)
  }

  async function handleMarkRead(n: Notification) {
    if (n.read) return
    try {
      await http.post(`/notifications/${n.id}/read`)
      markRead(n.id)
    } catch { /* ignore */ }
  }

  return (
    <div ref={ref} className="relative">
      <button
        aria-label="Notifications"
        data-testid="notification-bell"
        onClick={handleOpen}
        className="relative p-1 text-gray-700 hover:text-black"
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        {unreadCount > 0 && (
          <span
            data-testid="notification-badge"
            className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="notification-panel"
          className="absolute right-0 mt-2 w-80 bg-white border rounded shadow-lg z-50 max-h-96 overflow-y-auto"
        >
          <div className="px-4 py-2 border-b font-semibold text-sm">Notifications</div>
          {notifications.length === 0 ? (
            <div className="px-4 py-6 text-sm text-gray-500 text-center">No notifications yet</div>
          ) : (
            <ul>
              {(notifications as Notification[]).map(n => (
                <li
                  key={n.id}
                  data-testid={`notification-item-${n.kind}`}
                  onClick={() => handleMarkRead(n)}
                  className={`px-4 py-3 text-sm cursor-pointer border-b hover:bg-gray-50 ${n.read ? 'text-gray-500' : 'font-medium'}`}
                >
                  <span className="capitalize">{n.kind.replace('_', ' ')}</span>
                  {!n.read && <span className="ml-2 inline-block w-2 h-2 rounded-full bg-blue-500" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
