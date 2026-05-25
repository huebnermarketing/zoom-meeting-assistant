import { describe, it, expect, beforeEach } from 'vitest'
import { useNotificationStore } from '../notificationStore'
import type { Notification } from '../../types'

const makeNotif = (id: string, read = false): Notification => ({
  id,
  user_id: 'user1',
  kind: 'swap_request',
  payload: { message: 'You have a new swap request' },
  read,
  created_at: '2024-01-01T00:00:00Z',
})

beforeEach(() => {
  useNotificationStore.setState({ notifications: [], unreadCount: 0 })
})

describe('notificationStore', () => {
  it('setNotifications replaces list and recalculates unreadCount', () => {
    useNotificationStore.getState().setNotifications([makeNotif('a'), makeNotif('b', true), makeNotif('c')])
    expect(useNotificationStore.getState().notifications).toHaveLength(3)
    expect(useNotificationStore.getState().unreadCount).toBe(2)
  })

  it('markRead sets read=true on the correct item', () => {
    useNotificationStore.getState().setNotifications([makeNotif('a'), makeNotif('b')])
    useNotificationStore.getState().markRead('a')
    const a = useNotificationStore.getState().notifications.find(n => n.id === 'a')
    expect(a?.read).toBe(true)
  })

  it('markRead does not change other notifications', () => {
    useNotificationStore.getState().setNotifications([makeNotif('a'), makeNotif('b')])
    useNotificationStore.getState().markRead('a')
    const b = useNotificationStore.getState().notifications.find(n => n.id === 'b')
    expect(b?.read).toBe(false)
  })

  it('markRead decrements unreadCount', () => {
    useNotificationStore.getState().setNotifications([makeNotif('a'), makeNotif('b')])
    expect(useNotificationStore.getState().unreadCount).toBe(2)
    useNotificationStore.getState().markRead('a')
    expect(useNotificationStore.getState().unreadCount).toBe(1)
  })

  it('addNotification prepends and increments unreadCount when read=false', () => {
    useNotificationStore.getState().setNotifications([makeNotif('old')])
    useNotificationStore.getState().addNotification(makeNotif('new'))
    expect(useNotificationStore.getState().notifications[0].id).toBe('new')
    expect(useNotificationStore.getState().unreadCount).toBe(2)
  })

  it('addNotification does not increment unreadCount for read notifications', () => {
    useNotificationStore.getState().setNotifications([makeNotif('old')])
    useNotificationStore.getState().addNotification(makeNotif('read-new', true))
    expect(useNotificationStore.getState().notifications[0].id).toBe('read-new')
    expect(useNotificationStore.getState().unreadCount).toBe(1)
  })
})
