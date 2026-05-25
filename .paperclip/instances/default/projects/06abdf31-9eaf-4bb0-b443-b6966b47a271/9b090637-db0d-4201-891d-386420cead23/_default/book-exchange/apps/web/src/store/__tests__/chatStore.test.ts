import { describe, it, expect, beforeEach } from 'vitest'
import { useChatStore } from '../chatStore'
import type { Message } from '../../types'

const makeMsg = (id: string, swapId: string): Message => ({
  id,
  swap_id: swapId,
  sender_id: 'user1',
  body: `Message ${id}`,
  created_at: '2024-01-01T00:00:00Z',
})

beforeEach(() => {
  useChatStore.setState({ messages: {} })
})

describe('chatStore', () => {
  it('addMessage appends to the swap thread', () => {
    useChatStore.getState().addMessage('swap1', makeMsg('m1', 'swap1'))
    useChatStore.getState().addMessage('swap1', makeMsg('m2', 'swap1'))
    expect(useChatStore.getState().messages['swap1']).toHaveLength(2)
  })

  it('addMessage creates the array if swap thread is missing', () => {
    useChatStore.getState().addMessage('new-swap', makeMsg('m1', 'new-swap'))
    expect(useChatStore.getState().messages['new-swap']).toHaveLength(1)
  })

  it('setMessages replaces messages for a swap', () => {
    useChatStore.getState().addMessage('swap1', makeMsg('old', 'swap1'))
    useChatStore.getState().setMessages('swap1', [makeMsg('new1', 'swap1'), makeMsg('new2', 'swap1')])
    expect(useChatStore.getState().messages['swap1']).toHaveLength(2)
    expect(useChatStore.getState().messages['swap1'][0].id).toBe('new1')
  })

  it('clearChat empties the array for that swapId', () => {
    useChatStore.getState().addMessage('swap1', makeMsg('m1', 'swap1'))
    useChatStore.getState().clearChat('swap1')
    expect(useChatStore.getState().messages['swap1']).toHaveLength(0)
  })

  it('clearChat does not affect other swaps', () => {
    useChatStore.getState().addMessage('swap1', makeMsg('m1', 'swap1'))
    useChatStore.getState().addMessage('swap2', makeMsg('m2', 'swap2'))
    useChatStore.getState().clearChat('swap1')
    expect(useChatStore.getState().messages['swap2']).toHaveLength(1)
  })
})
