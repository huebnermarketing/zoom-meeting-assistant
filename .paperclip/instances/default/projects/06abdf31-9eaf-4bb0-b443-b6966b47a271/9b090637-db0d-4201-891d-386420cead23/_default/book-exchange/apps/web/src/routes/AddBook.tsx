import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookForm, type BookFormValues } from '../components/Books/BookForm'
import { http, call } from '../lib/api'
import type { Book } from '../types'

export default function AddBook() {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  async function submit(v: BookFormValues) {
    setBusy(true)
    try {
      const b = await call<Book>(http.post('/books', v))
      nav(`/books/${b.id}`)
    } finally { setBusy(false) }
  }
  return (
    <div className="max-w-md mx-auto p-8 space-y-4">
      <h1 className="text-2xl font-semibold">Add a book</h1>
      <BookForm onSubmit={submit} busy={busy} />
    </div>
  )
}
