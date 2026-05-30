import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCheckoutCreate = vi.fn()
const mockPortalCreate = vi.fn()
const mockConstructEvent = vi.fn()

vi.mock('stripe', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      checkout: { sessions: { create: mockCheckoutCreate } },
      billingPortal: { sessions: { create: mockPortalCreate } },
      webhooks: { constructEvent: mockConstructEvent },
    })),
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.STRIPE_PRICE_ID = 'price_x'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x'
  process.env.PUBLIC_URL = 'https://nexara.example'
})

import { createCheckoutSession, createPortalSession, verifyWebhook } from '../src/stripe'

describe('createCheckoutSession', () => {
  it('creates a subscription checkout session for the price with user reference', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ url: 'https://checkout.stripe/x' })
    const url = await createCheckoutSession('user-1')
    expect(url).toBe('https://checkout.stripe/x')
    const arg = mockCheckoutCreate.mock.calls[0][0]
    expect(arg.mode).toBe('subscription')
    expect(arg.line_items[0]).toEqual({ price: 'price_x', quantity: 1 })
    expect(arg.client_reference_id).toBe('user-1')
    expect(arg.success_url).toContain('/dashboard')
  })

  it('reuses an existing customer when provided', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ url: 'u' })
    await createCheckoutSession('user-1', 'cus_123')
    expect(mockCheckoutCreate.mock.calls[0][0].customer).toBe('cus_123')
  })
})

describe('createPortalSession', () => {
  it('creates a billing portal session for the customer', async () => {
    mockPortalCreate.mockResolvedValueOnce({ url: 'https://portal/x' })
    const url = await createPortalSession('cus_123')
    expect(url).toBe('https://portal/x')
    expect(mockPortalCreate.mock.calls[0][0].customer).toBe('cus_123')
  })
})

describe('verifyWebhook', () => {
  it('constructs the event from the raw body and signature', () => {
    mockConstructEvent.mockReturnValueOnce({ type: 'checkout.session.completed' })
    const evt = verifyWebhook(Buffer.from('{}'), 'sig')
    expect(evt.type).toBe('checkout.session.completed')
    expect(mockConstructEvent).toHaveBeenCalledWith(Buffer.from('{}'), 'sig', 'whsec_x')
  })
})
