import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockUpsert = vi.fn()
const mockSingle = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ upsert: mockUpsert, select: mockSelect }),
  }),
}))

import { getSubscription, setPlan } from '../src/billing'

beforeEach(() => {
  vi.clearAllMocks()
  mockSingle.mockResolvedValue({ data: { plan: 'pro', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'active' }, error: null })
  mockEq.mockReturnValue({ single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockResolvedValue({ error: null })
})

describe('getSubscription', () => {
  it('returns the row when it exists', async () => {
    const sub = await getSubscription('user-1')
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(sub.plan).toBe('pro')
    expect(sub.stripe_customer_id).toBe('cus_1')
  })

  it('defaults to free plan when no row exists', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    const sub = await getSubscription('user-1')
    expect(sub).toEqual({ plan: 'free', stripe_customer_id: null, stripe_subscription_id: null, status: null })
  })
})

describe('setPlan', () => {
  it('upserts the subscription on user_id conflict', async () => {
    await setPlan('user-1', { plan: 'pro', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', status: 'active' })
    const arg = mockUpsert.mock.calls[0]
    expect(arg[0]).toMatchObject({ user_id: 'user-1', plan: 'pro', stripe_customer_id: 'cus_1' })
    expect(arg[1]).toEqual({ onConflict: 'user_id' })
  })

  it('throws on error', async () => {
    mockUpsert.mockResolvedValueOnce({ error: { message: 'fail' } })
    await expect(setPlan('user-1', { plan: 'free' })).rejects.toThrow('fail')
  })
})
