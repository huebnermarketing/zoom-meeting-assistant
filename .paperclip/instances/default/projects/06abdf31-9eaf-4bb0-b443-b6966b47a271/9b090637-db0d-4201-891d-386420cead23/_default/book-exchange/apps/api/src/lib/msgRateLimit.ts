// In-memory rate limiter: 30 messages per minute per (userId:swapId) key.
const msgRateLimitMap = new Map<string, { count: number; resetAt: number }>()

export function checkMsgRateLimit(key: string, now = Date.now()): boolean {
  const entry = msgRateLimitMap.get(key)
  if (!entry || now > entry.resetAt) {
    msgRateLimitMap.set(key, { count: 1, resetAt: now + 60_000 })
    return true
  }
  if (entry.count >= 30) return false
  entry.count++
  return true
}

export function resetMsgRateLimit(key: string): void {
  msgRateLimitMap.delete(key)
}

export function clearMsgRateLimitForUser(userId: string): void {
  for (const key of msgRateLimitMap.keys()) {
    if (key.startsWith(`${userId}:`)) msgRateLimitMap.delete(key)
  }
}
