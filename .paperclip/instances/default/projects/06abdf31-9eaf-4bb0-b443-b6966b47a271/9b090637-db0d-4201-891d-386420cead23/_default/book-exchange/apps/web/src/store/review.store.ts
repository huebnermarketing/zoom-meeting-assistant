import { create } from 'zustand'
import { http, call } from '../lib/api'
import type { Review } from '../types'

interface ReviewState {
  reviews: Review[]
  loading: boolean
  error: string | null
  submittedSwapIds: Set<string>
  fetchUserReviews: (userId: string) => Promise<void>
  submitReview: (swapId: string, stars: number, comment?: string) => Promise<void>
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  reviews: [],
  loading: false,
  error: null,
  submittedSwapIds: new Set(),

  fetchUserReviews: async (userId) => {
    set({ loading: true, error: null })
    try {
      const data = await call<Review[]>(http.get(`/reviews/user/${userId}`))
      set({ reviews: data, loading: false })
    } catch (e) {
      set({ error: (e as Error).message, loading: false })
    }
  },

  submitReview: async (swapId, stars, comment) => {
    const data = await call<Review>(http.post('/reviews', {
      swap_id: swapId,
      stars,
      comment: comment ?? null,
    }))
    const prev = get().submittedSwapIds
    set(s => ({
      reviews: [data, ...s.reviews],
      submittedSwapIds: new Set([...prev, swapId]),
    }))
  },
}))
