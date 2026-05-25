import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { http, call } from '../lib/api'

interface SwapBook { id: string; title: string; author: string; photo_url: string | null }
interface Swap {
  id: string
  requester_id: string
  owner_id: string
  offered_book: SwapBook
  wanted_book: SwapBook
  status: string
  created_at: string
}

export default function Swaps() {
  const [swaps, setSwaps] = useState<Swap[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    call<Swap[]>(http.get('/swaps'))
      .then(setSwaps)
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <div className="p-8">Loading…</div>

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-4">
      <h1 className="text-2xl font-semibold">My Swaps</h1>
      {swaps.length === 0 && <p className="text-gray-500">No swaps yet.</p>}
      <ul className="space-y-3">
        {swaps.map(s => (
          <li key={s.id} className="p-4 border rounded space-y-1">
            <Link to={`/swaps/${s.id}`} className="font-medium underline">
              {s.offered_book.title} ↔ {s.wanted_book.title}
            </Link>
            <p className="text-sm text-gray-600">
              Status:{' '}
              <span data-testid={`swap-status-${s.id}`} className="font-medium capitalize">{s.status}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
