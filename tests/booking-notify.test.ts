import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUserById = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ auth: { admin: { getUserById: mockGetUserById } } }),
}))
const mockGetBotById = vi.fn()
vi.mock('../src/bots', () => ({ getBotById: (...a: unknown[]) => mockGetBotById(...a) }))

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { notifyBooking } from '../src/booking-notify'

beforeEach(() => {
  vi.clearAllMocks()
  mockGetBotById.mockResolvedValue({ id: 'bot-1', name: 'Acme', user_id: 'user-1' })
  mockGetUserById.mockResolvedValue({ data: { user: { email: 'owner@biz.com' } }, error: null })
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('notifyBooking', () => {
  it('emails the visitor and the owner', async () => {
    await notifyBooking('bot-1', 'Tue, Jun 2 · 9:00 AM', 'visitor@x.com', 'Pat', 'note')
    const recipients = mockSend.mock.calls.map(c => c[0].to)
    expect(recipients).toContain('visitor@x.com')
    expect(recipients).toContain('owner@biz.com')
  })

  it('throws if a send errors', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'fail' } })
    await expect(notifyBooking('bot-1', 'X', 'v@x.com', 'P', '')).rejects.toThrow('fail')
  })
})
