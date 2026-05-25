export type LatLng = { lat: number; lng: number }

const R = 6371000 // earth radius in m

export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const s = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2)
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function jitterPoint(p: LatLng, minM: number, maxM: number): LatLng {
  const distance = minM + Math.random() * (maxM - minM)
  const bearing = Math.random() * 2 * Math.PI
  const lat1 = (p.lat * Math.PI) / 180
  const lng1 = (p.lng * Math.PI) / 180
  const dR = distance / R
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(bearing))
  const lng2 = lng1 + Math.atan2(
    Math.sin(bearing) * Math.sin(dR) * Math.cos(lat1),
    Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2),
  )
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI }
}
