import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { notifyWebsiteOrder } from '../src/website-notify'
import type { WebsiteOrder } from '../src/website-orders'

const ORDER: WebsiteOrder = {
  id: 'ord_1', created_at: '2026-05-31T00:00:00Z', amount_cents: 49900, status: 'paid',
  customer_name: 'Pat', customer_email: 'pat@x.com', business_name: 'Pampered Paw',
  brief: 'A grooming site\nwith booking', wants_agent: true, stripe_session_id: 'cs_1',
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.ORDERS_EMAIL = 'ops@nexara.com'
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('notifyWebsiteOrder', () => {
  it('emails the operator with the brief, price, and agent flag', async () => {
    await notifyWebsiteOrder(ORDER)
    const op = mockSend.mock.calls.find(c => c[0].to === 'ops@nexara.com')![0]
    expect(op.html).toContain('A grooming site')
    expect(op.html).toContain('$499')
    expect(op.html).toContain('Yes')
  })

  it('emails the customer a confirmation', async () => {
    await notifyWebsiteOrder(ORDER)
    const cust = mockSend.mock.calls.find(c => c[0].to === 'pat@x.com')![0]
    expect(cust.subject).toContain('confirmed')
  })

  it('throws if a send errors', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'fail' } })
    await expect(notifyWebsiteOrder(ORDER)).rejects.toThrow('fail')
  })
})
