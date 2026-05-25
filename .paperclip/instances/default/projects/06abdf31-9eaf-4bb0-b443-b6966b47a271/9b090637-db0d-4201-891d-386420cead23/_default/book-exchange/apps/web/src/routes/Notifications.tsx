import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { http, call } from '../lib/api'

interface AppNotification {
  id: string
  kind: string
  payload: Record<string, unknown>
  read: boolean
  created_at: string
}

function notificationText(n: AppNotification): { text: string; link?: string } {
  const p = n.payload as { swap_id?: string; action?: string }
  if (n.kind === 'swap_update' && p.action && p.swap_id) {
    const labels: Record<string, string> = {
      requested: 'Someone requested a swap with you',
      accepted: 'Your swap request was accepted',
      declined: 'Your swap request was declined',
      cancelled: 'A swap was cancelled',
      confirmed: 'The other party confirmed the swap',
      completed: 'A swap was completed',
    }
    return { text: labels[p.action] ?? `Swap ${p.action}`, link: `/swaps/${p.swap_id}` }
  }
  return { text: n.kind.replace(/_/g, ' ') }
}

export default function Notifications() {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    call<AppNotification[]>(http.get('/notifications'))
      .then(setNotifications)
      .finally(() => setLoading(false))
  }, [])

  async function markRead(n: AppNotification) {
    if (n.read) return
    try {
      await http.post(`/notifications/${n.id}/read`)
      setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x))
    } catch { /* ignore */ }
  }

  if (loading) return <div className="p-8">Loading…</div>

  return (
    <div className="max-w-xl mx-auto p-4">
      <h1 className="text-2xl font-bold mb-4">Notifications</h1>

      {notifications.length === 0 && (
        <p className="py-8 text-center text-gray-500">No notifications yet.</p>
      )}

      <ul data-testid="notifications-list" className="space-y-2">
        {notifications.map(n => {
          const { text, link } = notificationText(n)
          const content = (
            <div
              onClick={() => markRead(n)}
              className={`flex items-start gap-3 p-4 border rounded-lg cursor-pointer transition-colors ${
                n.read ? 'hover:bg-gray-50' : 'bg-blue-50 border-blue-200 hover:bg-blue-100'
              }`}
            >
              <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${n.read ? 'bg-transparent' : 'bg-blue-500'}`} />
              <div className="flex-1 min-w-0">
                <p data-testid="notification-text" className={`text-sm ${n.read ? 'text-gray-600' : 'font-medium text-gray-900'}`}>
                  {text}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
            </div>
          )
          return (
            <li key={n.id} data-testid="notification-item">
              {link ? <Link to={link}>{content}</Link> : content}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
