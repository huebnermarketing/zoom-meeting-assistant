import { create } from 'zustand'
import type { SwapRequest } from '../types'

interface SwapState {
  swaps: SwapRequest[]
  activeSwap: SwapRequest | null
  setSwaps: (swaps: SwapRequest[]) => void
  addSwap: (swap: SwapRequest) => void
  updateSwap: (id: string, patch: Partial<SwapRequest>) => void
  setActiveSwap: (swap: SwapRequest | null) => void
}

export const useSwapStore = create<SwapState>(set => ({
  swaps: [],
  activeSwap: null,
  setSwaps: swaps => set({ swaps }),
  addSwap: swap => set(state => ({ swaps: [...state.swaps, swap] })),
  updateSwap: (id, patch) => set(state => ({
    swaps: state.swaps.map(s => s.id === id ? { ...s, ...patch } : s),
  })),
  setActiveSwap: swap => set({ activeSwap: swap }),
}))
