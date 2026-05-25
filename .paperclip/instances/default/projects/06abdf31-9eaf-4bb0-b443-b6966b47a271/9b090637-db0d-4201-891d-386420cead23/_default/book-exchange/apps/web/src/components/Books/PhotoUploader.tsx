import { useState } from 'react'
import { uploadBookPhoto } from '../../lib/firebase'
import { useAuth } from '../../store/auth.store'

export function PhotoUploader({ onUploaded }: { onUploaded: (url: string) => void }) {
  const user = useAuth(s => s.user)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [err, setErr] = useState('')

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f || !user) return
    setBusy(true); setErr('')
    try {
      const url = await uploadBookPhoto(f, user.id)
      setPreview(url)
      onUploaded(url)
    } catch (e: unknown) { setErr(e instanceof Error ? e.message : 'Upload failed') }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-2">
      <input type="file" accept="image/*" onChange={onFile} disabled={busy} />
      {busy && <p className="text-sm">Uploading…</p>}
      {err && <p className="text-red-600 text-sm">{err}</p>}
      {preview && <img src={preview} alt="" className="h-32 rounded border" />}
    </div>
  )
}
