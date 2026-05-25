import { describe, it, expect, beforeEach } from 'vitest'
import { useSwapStore } from '../swapStore'
import type { SwapRequest } from '../../types'

const makeSwap = (id: string): SwapRequest => ({
  id,
  requester_id: 'user1',
  owner_id: 'user2',
  offered_book_id: 'book1',
  wanted_book_id: 'book2',
  status: 'pending',
  requester_confirmed: false,
  owner_confirmed: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
})

beforeEach(() => {
  useSwapStore.setState({ swaps: [], activeSwap: null })
})

describe('swapStore', () => {
  it('setSwaps replaces the list', () => {
    useSwapStore.getState().setSwaps([makeSwap('a'), makeSwap('b')])
    expect(useSwapStore.getState().swaps).toHaveLength(2)
  })

  it('addSwap appends a swap', () => {
    useSwapStore.getState().addSwap(makeSwap('x'))
    expect(useSwapStore.getState().swaps).toHaveLength(1)
    expect(useSwapStore.getState().swaps[0].id).toBe('x')
  })

  it('updateSwap merges only changed fields', () => {
    useSwapStore.getState().addSwap(makeSwap('m'))
    useSwapStore.getState().updateSwap('m', { status: 'accepted' })
    const swap = useSwapStore.getState().swaps[0]
    expect(swap.status).toBe('accepted')
    expect(swap.requester_id).toBe('user1')
  })

  it('updateSwap leaves other swaps unchanged', () => {
    useSwapStore.getState().setSwaps([makeSwap('a'), makeSwap('b')])
    useSwapStore.getState().updateSwap('a', { status: 'completed' })
    expect(useSwapStore.getState().swaps.find(s => s.id === 'b')?.status).toBe('pending')
  })

  it('setActiveSwap updates activeSwap', () => {
    useSwapStore.getState().setActiveSwap(makeSwap('active'))
    expect(useSwapStore.getState().activeSwap?.id).toBe('active')
  })

  it('setActiveSwap can clear to null', () => {
    useSwapStore.getState().setActiveSwap(makeSwap('active'))
    useSwapStore.getState().setActiveSwap(null)
    expect(useSwapStore.getState().activeSwap).toBeNull()
  })
})
