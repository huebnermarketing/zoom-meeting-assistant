import { create } from 'zustand'
import type { Message } from '../types'

interface ChatState {
  messages: Record<string, Message[]>
  addMessage: (swapId: string, msg: Message) => void
  setMessages: (swapId: string, msgs: Message[]) => void
  clearChat: (swapId: string) => void
}

export const useChatStore = create<ChatState>(set => ({
  messages: {},
  addMessage: (swapId, msg) => set(state => ({
    messages: {
      ...state.messages,
      [swapId]: [...(state.messages[swapId] ?? []), msg],
    },
  })),
  setMessages: (swapId, msgs) => set(state => ({
    messages: { ...state.messages, [swapId]: msgs },
  })),
  clearChat: swapId => set(state => ({
    messages: { ...state.messages, [swapId]: [] },
  })),
}))
