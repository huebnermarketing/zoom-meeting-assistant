import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { http, call } from '../lib/api'
import type { Book } from '../types'

type BookWithOwner = Book & {
  owner: { id: string; display_name: string; rating_avg: number; rating_count: number }
}

export default function BookDetail() {
  const { id } = useParams<{ id: string }>()
  const [book, setBook] = useState<BookWithOwner | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!id) return
    call<BookWithOwner>(http.get(`/books/${id}`)).then(setBook).catch(e => setErr(e instanceof Error ? e.message : 'Error'))
  }, [id])

  if (err) return <div className="p-8 text-red-600">{err}</div>
  if (!book) return <div className="p-8">Loading…</div>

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
    </div>
  )
}
