import { useEffect, useState } from 'react'
import { http, call } from '../lib/api'

interface WishlistItem { id: string; title: string; author: string; created_at: string }

export default function Wishlist() {
  const [items, setItems] = useState<WishlistItem[]>([])
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [err, setErr] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    call<WishlistItem[]>(http.get('/wishlist')).then(setItems)
  }, [])

  async function addEntry(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setAdding(true)
    try {
      const item = await call<WishlistItem>(http.post('/wishlist', { title, author }))
      setItems(prev => [item, ...prev])
      setTitle(''); setAuthor('')
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed') }
    finally { setAdding(false) }
  }

  async function removeEntry(id: string) {
    try {
      await call(http.delete(`/wishlist/${id}`))
      setItems(prev => prev.filter(i => i.id !== id))
    } catch { /* ignore */ }
  }

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-6">
      <h1 className="text-2xl font-semibold">My Wishlist</h1>
      <form onSubmit={addEntry} className="space-y-3">
        <input
          data-testid="wishlist-title"
          className="w-full border rounded px-3 py-2"
          placeholder="Book title"
          value={title}
          onChange={e => setTitle(e.target.value)}
          required
        />
        <input
          data-testid="wishlist-author"
          className="w-full border rounded px-3 py-2"
          placeholder="Author"
          value={author}
          onChange={e => setAuthor(e.target.value)}
          required
        />
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <button
          data-testid="wishlist-add"
          type="submit"
          disabled={adding}
          className="bg-black text-white px-4 py-2 rounded disabled:opacity-50"
        >
          {adding ? 'Adding…' : 'Add to wishlist'}
        </button>
      </form>

      <ul data-testid="wishlist-list" className="space-y-2">
        {items.map(item => (
          <li key={item.id} data-testid="wishlist-item" className="flex items-center justify-between p-3 border rounded">
            <div>
              <span className="font-medium">{item.title}</span>
              <span className="ml-2 text-sm text-gray-600">{item.author}</span>
            </div>
            <button onClick={() => removeEntry(item.id)} className="text-sm text-red-600 underline">Remove</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
