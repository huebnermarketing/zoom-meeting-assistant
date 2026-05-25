import { create } from 'zustand'
import { http, call } from '../lib/api'
import type { NearbyBook } from '../types'

interface BooksState {
  nearby: NearbyBook[]
  loading: boolean
  fetchNearby: (lat: number, lng: number, radiusKm: number, q?: string, genre?: string) => Promise<void>
}

export const useBooks = create<BooksState>(set => ({
  nearby: [],
  loading: false,
  fetchNearby: async (lat, lng, radiusKm, q, genre) => {
    set({ loading: true })
    try {
      const r = await call<{ items: NearbyBook[] }>(
        http.get('/books/nearby', { params: { lat, lng, radius_km: radiusKm, q, genre } }),
      )
      set({ nearby: r.items })
    } finally { set({ loading: false }) }
  },
}))
