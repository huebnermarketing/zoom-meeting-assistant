import { describe, it, expect } from 'vitest'
import { jitterPoint, haversineMeters } from '../src/lib/geo.js'

describe('jitterPoint', () => {
  it('produces a point between 250m and 500m from the original', () => {
    const origin = { lat: 19.0760, lng: 72.8777 }
    for (let i = 0; i < 50; i++) {
      const out = jitterPoint(origin, 250, 500)
      const d = haversineMeters(origin, out)
      expect(d).toBeGreaterThanOrEqual(250)
      expect(d).toBeLessThanOrEqual(500)
    }
  })
})
