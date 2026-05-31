// Lightweight in-memory fixed-window rate limiter. Per-process (resets on
// redeploy); good enough to stop a single client hammering public endpoints
// and burning the shared Groq quota. Not a distributed limiter.

interface Window { count: number; resetAt: number }
const buckets = new Map<string, Window>()

export function checkRate(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const w = buckets.get(key)
  if (!w || now >= w.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (w.count >= limit) return false
  w.count++
  return true
}

// Occasionally drop expired buckets so the map can't grow unbounded.
export function sweepRate(now: number = Date.now()): void {
  for (const [k, w] of buckets) {
    if (now >= w.resetAt) buckets.delete(k)
  }
}
