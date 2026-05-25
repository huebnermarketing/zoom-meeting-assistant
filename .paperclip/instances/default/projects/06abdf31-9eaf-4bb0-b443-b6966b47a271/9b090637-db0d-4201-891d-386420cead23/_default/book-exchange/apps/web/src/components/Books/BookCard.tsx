import { Link } from 'react-router-dom'
import type { NearbyBook } from '../../types'

export function BookCard({ b }: { b: NearbyBook }) {
  return (
    <Link to={`/books/${b.id}`} className="flex gap-3 p-3 border rounded hover:bg-gray-50">
      {b.photo_url
        ? <img src={b.photo_url} alt="" className="w-16 h-16 object-cover rounded" />
        : <div className="w-16 h-16 bg-gray-100 rounded" />}
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{b.title}</p>
        <p className="text-sm text-gray-600 truncate">{b.author}</p>
        <p className="text-xs text-gray-500">{(b.distance_m / 1000).toFixed(1)} km · {b.owner_name}</p>
      </div>
    </Link>
  )
}
