import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { http, call } from '../lib/api'
import type { Book } from '../types'

export default function MyBooks() {
  const [books, setBooks] = useState<Book[]>([])
  useEffect(() => {
    call<Book[]>(http.get('/books/mine')).then(setBooks)
  }, [])

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-3">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-semibold">My books</h1>
        <Link to="/add-book" className="bg-black text-white px-3 py-2 rounded">+ Add book</Link>
      </div>
      {books.length === 0 && <p>No books yet.</p>}
      <ul className="space-y-2">
        {books.map(b => (
          <li key={b.id} className="p-3 border rounded">
            <Link to={`/books/${b.id}`} className="font-medium underline">{b.title}</Link>
            <span className="ml-2 text-sm text-gray-600">{b.author}</span>
            <span className="ml-2 text-xs uppercase text-gray-500">{b.status}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
