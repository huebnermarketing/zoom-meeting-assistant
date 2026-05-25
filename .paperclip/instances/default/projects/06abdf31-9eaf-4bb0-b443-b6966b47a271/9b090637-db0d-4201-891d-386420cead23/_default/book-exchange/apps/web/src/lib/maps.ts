let promise: Promise<typeof google> | null = null

export function loadGoogleMaps(): Promise<typeof google> {
  if (promise) return promise
  promise = new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.maps) {
      return resolve((window as any).google)
    }
    const s = document.createElement('script')
    s.src = `https://maps.googleapis.com/maps/api/js?key=${import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY}&libraries=marker`
    s.async = true
    s.onload = () => resolve((window as any).google)
    s.onerror = reject
    document.head.appendChild(s)
  })
  return promise
}
