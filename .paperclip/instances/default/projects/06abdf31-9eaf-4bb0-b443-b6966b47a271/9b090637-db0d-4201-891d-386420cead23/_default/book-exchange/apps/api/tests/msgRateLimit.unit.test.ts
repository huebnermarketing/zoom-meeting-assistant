import { describe, it, expect, beforeEach } from 'vitest'
import { checkMsgRateLimit, resetMsgRateLimit } from '../src/lib/msgRateLimit.js'

const KEY = 'user-a:swap-1'

beforeEach(() => resetMsgRateLimit(KEY))

describe('checkMsgRateLimit — 30 msg/min per key', () => {
  it('allows first message', () => {
    expect(checkMsgRateLimit(KEY)).toBe(true)
  })

  it('allows messages 1 through 30 in the same window', () => {
    const t = Date.now()
    for (let i = 0; i < 30; i++) {
      expect(checkMsgRateLimit(KEY, t)).toBe(true)
    }
  })

  it('blocks the 31st message in the same window', () => {
    const t = Date.now()
    for (let i = 0; i < 30; i++) checkMsgRateLimit(KEY, t)
    expect(checkMsgRateLimit(KEY, t)).toBe(false)
  })

  it('resets after the 60-second window expires', () => {
    const t = Date.now()
    for (let i = 0; i < 30; i++) checkMsgRateLimit(KEY, t)
    expect(checkMsgRateLimit(KEY, t)).toBe(false)

    // advance past the window
    const tAfter = t + 60_001
    expect(checkMsgRateLimit(KEY, tAfter)).toBe(true)
  })

  it('tracks different keys independently', () => {
    const OTHER = 'user-b:swap-2'
    resetMsgRateLimit(OTHER)
    const t = Date.now()
    for (let i = 0; i < 30; i++) checkMsgRateLimit(KEY, t)
    expect(checkMsgRateLimit(KEY, t)).toBe(false)

    // Other key is unaffected
    expect(checkMsgRateLimit(OTHER, t)).toBe(true)
    resetMsgRateLimit(OTHER)
  })

  it('exactly 30 messages are allowed per window (boundary check)', () => {
    const t = Date.now()
    const results: boolean[] = []
    for (let i = 0; i < 31; i++) results.push(checkMsgRateLimit(KEY, t))
    expect(results.slice(0, 30).every(Boolean)).toBe(true)
    expect(results[30]).toBe(false)
  })
})
