export interface Profile {
  id: string
  display_name: string
  avatar_url?: string | null
  city: string
  rating_avg: number
  rating_count: number
  created_at?: string
}

export interface Book {
  id: string
  owner_id: string
  title: string
  author: string
  genre?: string | null
  condition: 'new' | 'good' | 'fair' | 'worn'
  description?: string | null
  photo_url?: string | null
  status: 'available' | 'reserved' | 'swapped' | 'removed'
  created_at: string
}

export interface NearbyBook {
  id: string
  title: string
  author: string
  genre: string | null
  condition: string
  photo_url: string | null
  approx_lat: number
  approx_lng: number
  owner_id: string
  owner_name: string
  owner_rating: number
  distance_m: number
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

export type SwapStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'completed'

export interface SwapBook {
  id: string
  title: string
  author: string
  photo_url: string | null
}

export interface SwapRequest {
  id: string
  requester_id: string
  owner_id: string
  offered_book_id: string
  wanted_book_id: string
  status: SwapStatus
  requester_confirmed: boolean
  owner_confirmed: boolean
  created_at: string
  updated_at: string
  offered_book?: SwapBook
  wanted_book?: SwapBook
}

export interface Message {
  id: string
  swap_id: string
  sender_id: string
  body: string
  created_at: string
}

export interface Notification {
  id: string
  user_id: string
  kind: string
  payload: Record<string, unknown>
  read: boolean
  created_at: string
}

export interface WishlistEntry {
  id: string
  user_id: string
  title: string
  author: string
  created_at: string
}

export interface Review {
  id: string
  swap_id: string
  reviewer_id: string
  reviewee_id: string
  stars: number
  comment: string | null
  created_at: string
  reviewer?: { id: string; display_name: string; avatar_url: string | null }
}
