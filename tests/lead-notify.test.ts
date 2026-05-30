import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUserById = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    auth: { admin: { getUserById: mockGetUserById } },
  }),
}))

const mockSend = vi.fn()
vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}))

import { notifyOwnerOfLead } from '../src/lead-notify'

beforeEach(() => {
  vi.clearAllMocks()
  mockGetUserById.mockResolvedValue({ data: { user: { email: 'owner@biz.com' } }, error: null })
  mockSend.mockResolvedValue({ data: { id: 'msg_1' }, error: null })
})

describe('notifyOwnerOfLead', () => {
  it('emails the looked-up owner with the lead email and message', async () => {
    await notifyOwnerOfLead('user-1', 'visitor@x.com', 'How much is Pro?')
    expect(mockGetUserById).toHaveBeenCalledWith('user-1')
    const arg = mockSend.mock.calls[0][0]
    expect(arg.to).toBe('owner@biz.com')
    expect(arg.subject).toContain('visitor@x.com')
    expect(arg.html).toContain('How much is Pro?')
  })

  it('does nothing when the owner has no email', async () => {
    mockGetUserById.mockResolvedValueOnce({ data: { user: null }, error: null })
    await notifyOwnerOfLead('user-1', 'visitor@x.com', 'hi')
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('throws when Resend returns an error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'send failed' } })
    await expect(notifyOwnerOfLead('user-1', 'visitor@x.com', 'hi')).rejects.toThrow('send failed')
  })
})
