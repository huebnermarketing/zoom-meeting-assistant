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
