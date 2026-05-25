import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MapView } from '../components/Map/MapView'
import { BookCard } from '../components/Books/BookCard'
import { useBooks } from '../store/books.store'

export default function Home() {
  const nav = useNavigate()
  const { nearby, loading, fetchNearby } = useBooks()
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null)
  const [q, setQ] = useState('')
  const [radius, setRadius] = useState(5)

  useEffect(() => {
    navigator.geolocation.getCurrentPosition(
      p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setPos({ lat: 19.0760, lng: 72.8777 }),
    )
  }, [])

  useEffect(() => {
    if (pos) fetchNearby(pos.lat, pos.lng, radius, q || undefined)
  }, [pos, radius, q, fetchNearby])

  if (!pos) return <div className="p-8">Locating…</div>

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="border rounded px-3 py-2 flex-1 min-w-[200px]"
               placeholder="Search title or author"
               value={q} onChange={e => setQ(e.target.value)} />
        <select className="border rounded px-3 py-2" value={radius}
                onChange={e => setRadius(Number(e.target.value))}>
          {[1,5,10,25,50].map(r => <option key={r} value={r}>{r} km</option>)}
        </select>
        <Link to="/add-book" className="bg-black text-white px-3 py-2 rounded">+ Add book</Link>
      </div>

      <MapView center={pos} books={nearby} onPinClick={b => nav(`/books/${b.id}`)} />

      <div className="grid md:grid-cols-2 gap-2 mt-4">
        {loading && <p>Loading…</p>}
        {!loading && nearby.length === 0 && <p>No books nearby.</p>}
        {nearby.map(b => <BookCard key={b.id} b={b} />)}
      </div>
    </div>
  )
}
