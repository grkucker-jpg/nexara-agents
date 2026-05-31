import { describe, it, expect } from 'vitest'
import { checkRate } from '../src/rate-limit'

describe('checkRate', () => {
  it('allows requests up to the limit, then blocks', () => {
    const t0 = 1_000_000
    const key = 'ip-a'
    expect(checkRate(key, 3, 60_000, t0)).toBe(true)
    expect(checkRate(key, 3, 60_000, t0)).toBe(true)
    expect(checkRate(key, 3, 60_000, t0)).toBe(true)
    expect(checkRate(key, 3, 60_000, t0)).toBe(false) // 4th in window
  })

  it('resets after the window elapses', () => {
    const key = 'ip-b'
    expect(checkRate(key, 1, 60_000, 5_000_000)).toBe(true)
    expect(checkRate(key, 1, 60_000, 5_000_000)).toBe(false)
    // window passed
    expect(checkRate(key, 1, 60_000, 5_060_001)).toBe(true)
  })

  it('tracks separate keys independently', () => {
    const t0 = 9_000_000
    expect(checkRate('x', 1, 60_000, t0)).toBe(true)
    expect(checkRate('y', 1, 60_000, t0)).toBe(true) // different key, not blocked
    expect(checkRate('x', 1, 60_000, t0)).toBe(false)
  })
})
