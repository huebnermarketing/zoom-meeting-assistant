import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { io, type Socket } from 'socket.io-client'
import { http, call } from '../lib/api'
import { supabase } from '../lib/supabase'
import { useAuth } from '../store/auth.store'

interface SwapFull {
  id: string
  requester_id: string
  owner_id: string
  offered_book_id: string
  wanted_book_id: string
  status: string
  requester_confirmed: boolean
  owner_confirmed: boolean
  created_at: string
}
interface Msg { id: string; swap_id: string; sender_id: string; body: string; created_at: string }
interface ReviewForm { stars: number; comment: string }

export default function SwapDetail() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const [swap, setSwap] = useState<SwapFull | null>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [msgInput, setMsgInput] = useState('')
  const [err, setErr] = useState('')
  const [actionErr, setActionErr] = useState('')
  const [review, setReview] = useState<ReviewForm>({ stars: 5, comment: '' })
  const [reviewDone, setReviewDone] = useState(false)
  const socketRef = useRef<Socket | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!id) return
    call<SwapFull>(http.get(`/swaps/${id}`)).then(setSwap).catch(e => setErr(e instanceof Error ? e.message : 'Error'))
    call<Msg[]>(http.get(`/swaps/${id}/messages`)).then(setMsgs).catch(() => { /* not accepted yet */ })
  }, [id])

  useEffect(() => {
    if (!swap || swap.status !== 'accepted') return
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.access_token) return
      const socket = io(
        import.meta.env.VITE_API_BASE_URL?.replace('/api/v1', '') ?? 'http://localhost:8080',
        { auth: { token: session.access_token }, transports: ['websocket', 'polling'] }
      )
      socket.on('connect', () => { socket.emit('join_swap', swap.id) })
      socket.on('message', (m: Msg) => setMsgs(prev => [...prev, m]))
      socketRef.current = socket
    })
    return () => { socketRef.current?.disconnect() }
  }, [swap?.status, swap?.id])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs])

  async function acceptSwap() {
    if (!id) return
    setActionErr('')
    try {
      const updated = await call<SwapFull>(http.post(`/swaps/${id}/accept`))
      setSwap(updated)
    } catch (e) { setActionErr(e instanceof Error ? e.message : 'Failed') }
  }

  async function confirmSwap() {
    if (!id) return
    setActionErr('')
    try {
      const updated = await call<SwapFull>(http.post(`/swaps/${id}/complete`))
      setSwap(updated)
    } catch (e) { setActionErr(e instanceof Error ? e.message : 'Failed') }
  }

  async function sendMessage() {
    if (!msgInput.trim() || !swap || !socketRef.current) return
    socketRef.current.emit('send_message', { swapId: swap.id, body: msgInput.trim() })
    setMsgInput('')
  }

  async function submitReview() {
    if (!id) return
    try {
      await call(http.post('/reviews', { swap_id: id, stars: review.stars, comment: review.comment || undefined }))
      setReviewDone(true)
    } catch (e) { setActionErr(e instanceof Error ? e.message : 'Failed') }
  }

  if (err) return <div className="p-8 text-red-600">{err}</div>
  if (!swap) return <div className="p-8">Loading…</div>

  const isOwner = user?.id === swap.owner_id
  const isRequester = user?.id === swap.requester_id
  const myConfirmed = isRequester ? swap.requester_confirmed : swap.owner_confirmed

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-6">
      <div className="flex items-center gap-3">
        <Link to="/swaps" className="text-sm underline">← Swaps</Link>
        <h1 className="text-xl font-semibold">Swap details</h1>
        <span data-testid="swap-status" className="ml-auto text-sm capitalize font-medium px-2 py-1 bg-gray-100 rounded">
          {swap.status}
        </span>
      </div>

      {actionErr && <p className="text-red-600 text-sm">{actionErr}</p>}

      {/* Owner actions on pending swap */}
      {isOwner && swap.status === 'pending' && (
        <div className="space-x-3">
          <button data-testid="accept-swap" onClick={acceptSwap}
            className="bg-green-600 text-white px-4 py-2 rounded">Accept</button>
        </div>
      )}

      {/* Chat — only for accepted swaps */}
      {(swap.status === 'accepted' || swap.status === 'completed') && (
        <div className="border rounded">
          <div className="px-4 py-2 border-b font-semibold text-sm">Chat</div>
          <ul data-testid="message-list" className="p-4 space-y-2 max-h-64 overflow-y-auto">
            {msgs.map(m => (
              <li key={m.id}
                data-testid="chat-message"
                className={`text-sm ${m.sender_id === user?.id ? 'text-right text-blue-700' : 'text-gray-800'}`}>
                {m.body}
              </li>
            ))}
            <div ref={endRef} />
          </ul>
          {swap.status === 'accepted' && (
            <div className="flex gap-2 p-3 border-t">
              <input
                data-testid="chat-input"
                className="flex-1 border rounded px-3 py-1 text-sm"
                value={msgInput}
                onChange={e => setMsgInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendMessage()}
                placeholder="Type a message…"
              />
              <button data-testid="send-message" onClick={sendMessage}
                className="bg-black text-white px-3 py-1 rounded text-sm">Send</button>
            </div>
          )}
        </div>
      )}

      {/* Confirm completion */}
      {swap.status === 'accepted' && !myConfirmed && (
        <button data-testid="confirm-swap" onClick={confirmSwap}
          className="bg-blue-600 text-white px-4 py-2 rounded">Confirm swap complete</button>
      )}

      {/* Review form — only when completed and not yet reviewed */}
      {swap.status === 'completed' && !reviewDone && (
        <div data-testid="review-section" className="border rounded p-4 space-y-3">
          <h2 className="font-semibold">Leave a review</h2>
          <select data-testid="review-stars" className="border rounded px-3 py-2"
            value={review.stars} onChange={e => setReview(r => ({ ...r, stars: Number(e.target.value) }))}>
            {[5, 4, 3, 2, 1].map(s => <option key={s} value={s}>{s} ★</option>)}
          </select>
          <textarea data-testid="review-comment" className="w-full border rounded px-3 py-2 text-sm" rows={3}
            placeholder="Optional comment…" value={review.comment}
            onChange={e => setReview(r => ({ ...r, comment: e.target.value }))} />
          <button data-testid="submit-review" onClick={submitReview}
            className="bg-black text-white px-4 py-2 rounded">Submit review</button>
        </div>
      )}
      {reviewDone && (
        <p data-testid="review-submitted" className="text-green-700">Review submitted!</p>
      )}
    </div>
  )
}
