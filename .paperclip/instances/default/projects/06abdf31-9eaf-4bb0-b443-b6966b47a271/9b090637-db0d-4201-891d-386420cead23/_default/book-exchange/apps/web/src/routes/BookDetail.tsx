import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { http, call } from '../lib/api'
import { useAuth } from '../store/auth.store'
import type { Book } from '../types'

type BookWithOwner = Book & {
  owner: { id: string; display_name: string; rating_avg: number; rating_count: number }
}

export default function BookDetail() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const [book, setBook] = useState<BookWithOwner | null>(null)
  const [myBooks, setMyBooks] = useState<Book[]>([])
  const [err, setErr] = useState('')
  const [offeredId, setOfferedId] = useState('')
  const [swapDone, setSwapDone] = useState(false)
  const [swapErr, setSwapErr] = useState('')
  const [requesting, setRequesting] = useState(false)

  useEffect(() => {
    if (!id) return
    call<BookWithOwner>(http.get(`/books/${id}`)).then(setBook).catch(e => setErr(e instanceof Error ? e.message : 'Error'))
    call<Book[]>(http.get('/books/mine')).then(bs => setMyBooks(bs.filter(b => b.status === 'available')))
  }, [id])

  async function requestSwap() {
    if (!offeredId || !book) return
    setSwapErr(''); setRequesting(true)
    try {
      await call(http.post('/swaps', { offered_book_id: offeredId, wanted_book_id: book.id }))
      setSwapDone(true)
    } catch (e) {
      setSwapErr(e instanceof Error ? e.message : 'Failed to create swap')
    } finally {
      setRequesting(false)
    }
  }

  if (err) return <div className="p-8 text-red-600">{err}</div>
  if (!book) return <div className="p-8">Loading…</div>

  const isOwner = user?.id === book.owner_id

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-4">
      {book.photo_url && <img src={book.photo_url} alt="" className="w-full max-h-96 object-cover rounded" />}
      <h1 className="text-2xl font-semibold">{book.title}</h1>
      <p className="text-gray-700">{book.author}</p>
      <p className="text-sm text-gray-500">Condition: {book.condition}</p>
      {book.description && <p className="whitespace-pre-wrap">{book.description}</p>}
      <div className="border-t pt-3">
        <p className="text-sm">Offered by{' '}
          <Link to={`/profile/${book.owner.id}`} className="underline">{book.owner.display_name}</Link>{' '}
          · ★{book.owner.rating_avg.toFixed(1)} ({book.owner.rating_count})
        </p>
      </div>

      {!isOwner && book.status === 'available' && (
        <div data-testid="swap-request-section" className="border-t pt-4 space-y-3">
          <h2 className="font-semibold">Request a swap</h2>
          {swapDone ? (
            <p data-testid="swap-request-success" className="text-green-700">
              Swap request sent! <Link to="/swaps" className="underline">View your swaps</Link>
            </p>
          ) : (
            <>
              <select
                data-testid="offered-book-select"
                className="w-full border rounded px-3 py-2"
                value={offeredId}
                onChange={e => setOfferedId(e.target.value)}
              >
                <option value="">— Select a book to offer —</option>
                {myBooks.map(b => (
                  <option key={b.id} value={b.id}>{b.title} ({b.condition})</option>
                ))}
              </select>
              {swapErr && <p className="text-red-600 text-sm">{swapErr}</p>}
              <button
                data-testid="submit-swap-request"
                disabled={!offeredId || requesting}
                onClick={requestSwap}
                className="bg-black text-white px-4 py-2 rounded disabled:opacity-50"
              >
                {requesting ? 'Sending…' : 'Request swap'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
