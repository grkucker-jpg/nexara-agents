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
  process.env.STRIPE_PRICE_ID_BUSINESS = 'price_biz'
  process.env.STRIPE_PRICE_WEBSITE = 'price_web'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x'
  process.env.PUBLIC_URL = 'https://nexara.example'
})

import { createCheckoutSession, createPortalSession, verifyWebhook, createWebsiteCheckoutSession } from '../src/stripe'

describe('createCheckoutSession', () => {
  it('creates a Pro subscription checkout session for the pro price with user reference', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ url: 'https://checkout.stripe/x' })
    const url = await createCheckoutSession('user-1', 'pro')
    expect(url).toBe('https://checkout.stripe/x')
    const arg = mockCheckoutCreate.mock.calls[0][0]
    expect(arg.mode).toBe('subscription')
    expect(arg.line_items[0]).toEqual({ price: 'price_x', quantity: 1 })
    expect(arg.client_reference_id).toBe('user-1')
    expect(arg.metadata).toEqual({ user_id: 'user-1', plan: 'pro' })
    expect(arg.success_url).toContain('/dashboard')
  })

  it('uses the business price and plan metadata for a business checkout', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ url: 'b' })
    await createCheckoutSession('user-1', 'business')
    const arg = mockCheckoutCreate.mock.calls[0][0]
    expect(arg.line_items[0]).toEqual({ price: 'price_biz', quantity: 1 })
    expect(arg.metadata).toEqual({ user_id: 'user-1', plan: 'business' })
  })

  it('reuses an existing customer when provided', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ url: 'u' })
    await createCheckoutSession('user-1', 'pro', 'cus_123')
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

describe('createWebsiteCheckoutSession', () => {
  it('creates a one-time payment session with website metadata', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ id: 'cs_web_1', url: 'https://checkout/web' })
    const r = await createWebsiteCheckoutSession('ord_1', 'pat@x.com')
    expect(r).toEqual({ url: 'https://checkout/web', sessionId: 'cs_web_1' })
    const arg = mockCheckoutCreate.mock.calls[0][0]
    expect(arg.mode).toBe('payment')
    expect(arg.line_items[0]).toEqual({ price: 'price_web', quantity: 1 })
    expect(arg.customer_email).toBe('pat@x.com')
    expect(arg.metadata).toEqual({ type: 'website_order', order_id: 'ord_1' })
    expect(arg.success_url).toContain('/websites?ordered=1')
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
