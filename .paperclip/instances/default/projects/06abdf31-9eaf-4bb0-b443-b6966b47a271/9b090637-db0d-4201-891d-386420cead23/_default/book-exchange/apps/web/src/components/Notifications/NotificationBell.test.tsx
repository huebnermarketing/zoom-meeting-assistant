import { render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { NotificationBell } from './NotificationBell'
import { useNotificationStore } from '../../store/notificationStore'

beforeEach(() => {
  useNotificationStore.setState({ notifications: [], unreadCount: 0 })
})

describe('NotificationBell', () => {
  it('renders unread badge with count from store', () => {
    useNotificationStore.setState({ unreadCount: 3, notifications: [] })
    render(<NotificationBell />)
    expect(screen.getByTestId('unread-badge')).toHaveTextContent('3')
  })

  it('does not render badge when unreadCount is 0', () => {
    render(<NotificationBell />)
    expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument()
  })

  it('renders the notifications button', () => {
    render(<NotificationBell />)
    expect(screen.getByRole('button', { name: 'notifications' })).toBeInTheDocument()
  })
})
