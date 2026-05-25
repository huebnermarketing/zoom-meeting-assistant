import { create } from 'zustand'
import type { WishlistEntry } from '../types'

interface WishlistState {
  items: WishlistEntry[]
  setItems: (items: WishlistEntry[]) => void
  addItem: (item: WishlistEntry) => void
  removeItem: (id: string) => void
}

export const useWishlistStore = create<WishlistState>(set => ({
  items: [],
  setItems: items => set({ items }),
  addItem: item => set(state => ({ items: [...state.items, item] })),
  removeItem: id => set(state => ({ items: state.items.filter(i => i.id !== id) })),
}))
