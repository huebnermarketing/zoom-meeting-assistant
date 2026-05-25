import { useNotificationStore } from '../../store/notificationStore'

export function NotificationBell() {
  const unreadCount = useNotificationStore(s => s.unreadCount)
  return (
    <button aria-label="notifications">
      {unreadCount > 0 && <span data-testid="unread-badge">{unreadCount}</span>}
    </button>
  )
}
