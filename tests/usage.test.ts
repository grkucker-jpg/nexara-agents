import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSingle = vi.fn()
const mockEq2 = vi.fn()
const mockEq1 = vi.fn()
const mockSelect = vi.fn()
const mockUpsert = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: mockSelect, upsert: mockUpsert }),
  }),
}))

const mockGetSubscription = vi.fn()
vi.mock('../src/billing', () => ({
  getSubscription: (...a: unknown[]) => mockGetSubscription(...a),
}))

import { getUsage, incrementUsage, checkLimit } from '../src/usage'

beforeEach(() => {
  vi.clearAllMocks()
  mockSingle.mockResolvedValue({ data: { count: 5 }, error: null })
  mockEq2.mockReturnValue({ single: mockSingle })
  mockEq1.mockReturnValue({ eq: mockEq2 })
  mockSelect.mockReturnValue({ eq: mockEq1 })
  mockUpsert.mockResolvedValue({ error: null })
  mockGetSubscription.mockResolvedValue({ plan: 'free' })
})

describe('getUsage', () => {
  it('returns the count for the current period', async () => {
    const n = await getUsage('user-1')
    expect(n).toBe(5)
  })
  it('returns 0 when no usage row exists', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    const n = await getUsage('user-1')
    expect(n).toBe(0)
  })
})

describe('checkLimit', () => {
  it('allows a free user under 100', async () => {
    mockSingle.mockResolvedValueOnce({ data: { count: 42 }, error: null })
    const r = await checkLimit('user-1')
    expect(r).toEqual({ plan: 'free', used: 42, limit: 100, allowed: true })
  })
  it('blocks a free user at 100', async () => {
    mockSingle.mockResolvedValueOnce({ data: { count: 100 }, error: null })
    const r = await checkLimit('user-1')
    expect(r.allowed).toBe(false)
  })
  it('uses the 2000 limit for pro users', async () => {
    mockGetSubscription.mockResolvedValueOnce({ plan: 'pro' })
    mockSingle.mockResolvedValueOnce({ data: { count: 1500 }, error: null })
    const r = await checkLimit('user-1')
    expect(r).toEqual({ plan: 'pro', used: 1500, limit: 2000, allowed: true })
  })
  it('uses the 10000 limit for business users', async () => {
    mockGetSubscription.mockResolvedValueOnce({ plan: 'business' })
    mockSingle.mockResolvedValueOnce({ data: { count: 5000 }, error: null })
    const r = await checkLimit('user-1')
    expect(r).toEqual({ plan: 'business', used: 5000, limit: 10000, allowed: true })
  })
})

describe('incrementUsage', () => {
  it('upserts the current period row incremented', async () => {
    mockSingle.mockResolvedValueOnce({ data: { count: 7 }, error: null })
    await incrementUsage('user-1')
    const arg = mockUpsert.mock.calls[0]
    expect(arg[0]).toMatchObject({ user_id: 'user-1', count: 8 })
    expect(arg[1]).toEqual({ onConflict: 'user_id,period' })
  })
})
