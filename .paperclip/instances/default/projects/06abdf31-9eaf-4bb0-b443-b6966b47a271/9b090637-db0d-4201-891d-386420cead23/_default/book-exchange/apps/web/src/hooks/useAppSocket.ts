import { useEffect } from 'react'
import { useAuth } from '../store/auth.store'
import { connectSocket, disconnectSocket } from '../lib/socket'
import { useNotificationStore } from '../store/notificationStore'
import { useChatStore } from '../store/chatStore'
import { useSwapStore } from '../store/swapStore'
import type { Notification, Message, SwapRequest } from '../types'

export function useAppSocket() {
  const user = useAuth(s => s.user)

  useEffect(() => {
    if (!user) return

    let active = true
    connectSocket().then((socket) => {
      if (!active) return

      socket.on('notifications', (notifs: Notification[]) => {
        useNotificationStore.getState().setNotifications(notifs)
      })
      socket.on('notification', (notif: Notification) => {
        useNotificationStore.getState().addNotification(notif)
      })
      socket.on('message', (msg: Message) => {
        useChatStore.getState().addMessage(msg.swap_id, msg)
      })
      socket.on('swap_update', (swap: SwapRequest) => {
        useSwapStore.getState().updateSwap(swap.id, swap)
      })
    })

    return () => {
      active = false
      disconnectSocket()
    }
  }, [user?.id])
}
