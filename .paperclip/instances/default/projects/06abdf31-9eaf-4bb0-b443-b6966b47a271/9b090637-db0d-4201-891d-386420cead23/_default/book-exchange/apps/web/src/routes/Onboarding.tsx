import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { http, call } from '../lib/api'
import { useAuth } from '../store/auth.store'

export default function Onboarding() {
  const nav = useNavigate()
  const fetchProfile = useAuth(s => s.fetchProfile)
  const [displayName, setDisplayName] = useState('')
  const [city, setCity] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  function locate() {
    if (!('geolocation' in navigator)) return setErr('Location not supported')
    navigator.geolocation.getCurrentPosition(
      pos => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      e => setErr(e.message),
    )
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!coords) return setErr('Please share your location first')
    setLoading(true); setErr('')
    try {
      await call(http.post('/profile/init', { display_name: displayName, city, ...coords }))
      await fetchProfile()
      nav('/')
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Failed to save profile') }
    finally { setLoading(false) }
  }

  return (
    <div className="max-w-md mx-auto p-8 space-y-4">
      <h1 className="text-2xl font-semibold">Welcome — set up your profile</h1>
      <form onSubmit={save} className="space-y-3">
        <input className="w-full border rounded px-3 py-2" placeholder="Display name"
               value={displayName} onChange={e=>setDisplayName(e.target.value)} required />
        <input className="w-full border rounded px-3 py-2" placeholder="City"
               value={city} onChange={e=>setCity(e.target.value)} required />
        <button type="button" onClick={locate}
                className="w-full border rounded py-2">
          {coords ? `Location set (${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)})` : 'Share my location'}
        </button>
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <button disabled={loading || !coords} className="w-full bg-black text-white py-2 rounded">
          {loading ? 'Saving…' : 'Finish setup'}
        </button>
      </form>
    </div>
  )
}
