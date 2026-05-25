import { useState } from 'react'
import { PhotoUploader } from './PhotoUploader'

export interface BookFormValues {
  title: string
  author: string
  genre?: string
  condition: 'new' | 'good' | 'fair' | 'worn'
  description?: string
  photo_url?: string
}

export function BookForm({ onSubmit, busy }: {
  onSubmit: (v: BookFormValues) => Promise<void>
  busy: boolean
}) {
  const [v, setV] = useState<BookFormValues>({ title: '', author: '', condition: 'good' })
  const [err, setErr] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    try { await onSubmit(v) } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Submit failed') }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <input data-testid="book-title" className="w-full border rounded px-3 py-2" placeholder="Title"
             value={v.title} onChange={e => setV(s => ({...s, title: e.target.value}))} required />
      <input data-testid="book-author" className="w-full border rounded px-3 py-2" placeholder="Author"
             value={v.author} onChange={e => setV(s => ({...s, author: e.target.value}))} required />
      <input className="w-full border rounded px-3 py-2" placeholder="Genre (optional)"
             value={v.genre ?? ''} onChange={e => setV(s => ({...s, genre: e.target.value}))} />
      <select data-testid="book-condition" className="w-full border rounded px-3 py-2"
              value={v.condition}
              onChange={e => setV(s => ({...s, condition: e.target.value as BookFormValues['condition']}))}>
        <option value="new">New</option>
        <option value="good">Good</option>
        <option value="fair">Fair</option>
        <option value="worn">Worn</option>
      </select>
      <textarea className="w-full border rounded px-3 py-2" placeholder="Description (optional)"
                value={v.description ?? ''} onChange={e => setV(s => ({...s, description: e.target.value}))} />
      <PhotoUploader onUploaded={url => setV(s => ({...s, photo_url: url}))} />
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <button data-testid="book-submit" disabled={busy} className="bg-black text-white px-4 py-2 rounded">
        {busy ? 'Saving…' : 'List book'}
      </button>
    </form>
  )
}
