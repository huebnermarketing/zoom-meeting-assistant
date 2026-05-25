import { useEffect, useRef } from 'react'
import { loadGoogleMaps } from '../../lib/maps'
import type { NearbyBook } from '../../types'

export function MapView({
  center, books, onPinClick,
}: {
  center: { lat: number; lng: number }
  books: NearbyBook[]
  onPinClick: (b: NearbyBook) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<google.maps.Map | null>(null)
  const markersRef = useRef<google.maps.Marker[]>([])

  useEffect(() => {
    let cancelled = false
    loadGoogleMaps().then(g => {
      if (cancelled || !ref.current) return
      mapRef.current = new g.maps.Map(ref.current, { center, zoom: 13 })
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.forEach(m => m.setMap(null))
    markersRef.current = books.map(b => {
      const marker = new google.maps.Marker({
        map, position: { lat: b.approx_lat, lng: b.approx_lng }, title: b.title,
      })
      marker.addListener('click', () => onPinClick(b))
      return marker
    })
  }, [books, onPinClick])

  return <div ref={ref} className="w-full h-[60vh] rounded border" />
}
