import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockUpdate = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ from: () => ({ insert: mockInsert, update: mockUpdate }) }),
}))

import { createOrder, attachSession, markOrderPaid, WEBSITE_PRICE } from '../src/website-orders'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'ord_1' }, error: null }) }) })
})

describe('createOrder', () => {
  it('inserts a pending order with the $499 amount and returns the id', async () => {
    const r = await createOrder({ customerName: 'Pat', customerEmail: 'pat@x.com', businessName: 'Pampered Paw', brief: 'A grooming site', wantsAgent: true })
    expect(r).toEqual({ id: 'ord_1' })
    expect(WEBSITE_PRICE.amountCents).toBe(49900)
    const row = mockInsert.mock.calls[0][0]
    expect(row).toMatchObject({ amount_cents: 49900, customer_name: 'Pat', customer_email: 'pat@x.com', business_name: 'Pampered Paw', brief: 'A grooming site', wants_agent: true })
  })

  it('stores null business_name when omitted', async () => {
    await createOrder({ customerName: 'Pat', customerEmail: 'pat@x.com', brief: 'site', wantsAgent: false })
    expect(mockInsert.mock.calls[0][0].business_name).toBeNull()
  })
})

describe('attachSession', () => {
  it('updates the order with the stripe session id', async () => {
    mockUpdate.mockReturnValue({ eq: () => Promise.resolve({ error: null }) })
    await attachSession('ord_1', 'cs_test_1')
    expect(mockUpdate.mock.calls[0][0]).toEqual({ stripe_session_id: 'cs_test_1' })
  })
})

describe('markOrderPaid', () => {
  it('returns the row when it transitions pending -> paid', async () => {
    const order = { id: 'ord_1', status: 'paid', customer_email: 'pat@x.com' }
    mockUpdate.mockReturnValue({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: order, error: null }) }) }) }) })
    const r = await markOrderPaid('cs_test_1')
    expect(r).toEqual(order)
    expect(mockUpdate.mock.calls[0][0]).toEqual({ status: 'paid' })
  })

  it('returns null when no pending order matches (idempotent re-delivery)', async () => {
    mockUpdate.mockReturnValue({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) })
    expect(await markOrderPaid('cs_test_1')).toBeNull()
  })
})
