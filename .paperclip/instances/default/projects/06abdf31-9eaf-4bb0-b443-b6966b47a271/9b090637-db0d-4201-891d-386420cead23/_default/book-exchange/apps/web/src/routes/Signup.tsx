import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../store/auth.store'

export default function Signup() {
  const nav = useNavigate()
  const signUp = useAuth(s => s.signUp)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setMsg(''); setLoading(true)
    try {
      await signUp(email, password)
      setMsg('Check your email to confirm, then log in.')
      setTimeout(() => nav('/login'), 1500)
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Sign up failed') }
    finally { setLoading(false) }
  }

  return (
    <div className="max-w-sm mx-auto p-8">
      <h1 className="text-2xl font-semibold mb-6">Sign up</h1>
      <form onSubmit={submit} className="space-y-3">
        <input className="w-full border rounded px-3 py-2" type="email" placeholder="Email"
               value={email} onChange={e=>setEmail(e.target.value)} required />
        <input className="w-full border rounded px-3 py-2" type="password" placeholder="Password (min 6)"
               minLength={6} value={password} onChange={e=>setPassword(e.target.value)} required />
        {err && <p className="text-red-600 text-sm">{err}</p>}
        {msg && <p className="text-green-700 text-sm">{msg}</p>}
        <button disabled={loading} className="w-full bg-black text-white py-2 rounded">
          {loading ? 'Creating…' : 'Sign up'}
        </button>
      </form>
      <p className="mt-4 text-sm">Have an account? <Link className="underline" to="/login">Log in</Link></p>
    </div>
  )
}
