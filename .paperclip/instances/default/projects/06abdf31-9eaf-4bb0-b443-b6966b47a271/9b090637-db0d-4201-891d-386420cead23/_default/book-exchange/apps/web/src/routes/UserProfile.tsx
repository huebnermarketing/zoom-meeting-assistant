import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { http, call } from '../lib/api'
import type { Profile } from '../types'

interface Review {
  id: string
  stars: number
  comment: string | null
  created_at: string
  reviewer: { id: string; display_name: string; avatar_url: string | null }
}

export default function UserProfile() {
  const { id } = useParams<{ id: string }>()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [reviews, setReviews] = useState<Review[]>([])
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!id) return
    call<Profile>(http.get(`/profile/${id}`)).then(setProfile).catch(e => setErr(e instanceof Error ? e.message : 'Error'))
    call<Review[]>(http.get(`/reviews/user/${id}`)).then(setReviews)
  }, [id])

  if (err) return <div className="p-8 text-red-600">{err}</div>
  if (!profile) return <div className="p-8">Loading…</div>

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{profile.display_name}</h1>
        <p className="text-sm text-gray-600">{profile.city}</p>
        <p className="text-sm">★{profile.rating_avg.toFixed(1)} · {profile.rating_count} reviews</p>
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-3">Reviews</h2>
        {reviews.length === 0 && <p className="text-gray-500 text-sm">No reviews yet.</p>}
        <ul data-testid="reviews-list" className="space-y-3">
          {reviews.map(r => (
            <li key={r.id} data-testid="review-item" className="p-3 border rounded space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm">{r.reviewer.display_name}</span>
                <span className="text-yellow-500 text-sm">{'★'.repeat(r.stars)}</span>
              </div>
              {r.comment && <p className="text-sm text-gray-700">{r.comment}</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
