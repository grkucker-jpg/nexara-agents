import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUserById = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ auth: { admin: { getUserById: mockGetUserById } } }),
}))
const mockGetBotById = vi.fn()
vi.mock('../src/bots', () => ({ getBotById: (...a: unknown[]) => mockGetBotById(...a) }))

const mockGetAvailability = vi.fn()
vi.mock('../src/scheduling', () => ({ getAvailability: (...a: unknown[]) => mockGetAvailability(...a) }))

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { notifyBooking, notifyBookings } from '../src/booking-notify'

const START = '2026-06-02T13:00:00.000Z'

beforeEach(() => {
  vi.clearAllMocks()
  mockGetBotById.mockResolvedValue({ id: 'bot-1', name: 'Acme', user_id: 'user-1' })
  mockGetUserById.mockResolvedValue({ data: { user: { email: 'owner@biz.com' } }, error: null })
  mockGetAvailability.mockResolvedValue({ slot_minutes: 30, send_invites: true })
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('notifyBooking', () => {
  it('emails the visitor and the owner', async () => {
    await notifyBooking('bot-1', 'bk-1', START, 'Tue, Jun 2 · 9:00 AM', 'visitor@x.com', 'Pat', 'note')
    const recipients = mockSend.mock.calls.map(c => c[0].to)
    expect(recipients).toContain('visitor@x.com')
    expect(recipients).toContain('owner@biz.com')
  })

  it('attaches a per-recipient invite (METHOD:REQUEST) with the booking-id UID', async () => {
    await notifyBooking('bot-1', 'bk-1', START, 'Tue, Jun 2 · 9:00 AM', 'visitor@x.com', 'Pat', 'note')
    for (const call of mockSend.mock.calls) {
      const att = call[0].attachments[0]
      expect(att.filename).toBe('invite.ics')
      expect(att.contentType).toContain('method=REQUEST')
      const ics = Buffer.from(att.content, 'base64').toString('utf-8')
      expect(ics).toContain('METHOD:REQUEST')
      expect(ics).toContain('UID:bk-1@nexara')
      expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:' + call[0].to)
    }
  })

  it('omits attachments when send_invites is false', async () => {
    mockGetAvailability.mockResolvedValue({ slot_minutes: 30, send_invites: false })
    await notifyBooking('bot-1', 'bk-1', START, 'Tue, Jun 2 · 9:00 AM', 'visitor@x.com', 'Pat', 'note')
    for (const call of mockSend.mock.calls) {
      expect(call[0].attachments).toBeUndefined()
    }
  })

  it('throws if a send errors', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'fail' } })
    await expect(notifyBooking('bot-1', 'bk-1', START, 'X', 'v@x.com', 'P', '')).rejects.toThrow('fail')
  })
})

describe('notifyBookings (multi-date)', () => {
  const MANY = [
    { id: 'a', start: '2026-06-02T13:00:00.000Z', label: 'Tue, Jun 2 · 9:00 AM' },
    { id: 'b', start: '2026-06-04T13:00:00.000Z', label: 'Thu, Jun 4 · 9:00 AM' },
  ]
  it('emails visitor and owner, listing every booked date', async () => {
    await notifyBookings('bot-1', MANY, 'visitor@x.com', 'Pat', 'note')
    const recipients = mockSend.mock.calls.map(c => c[0].to)
    expect(recipients).toContain('visitor@x.com')
    expect(recipients).toContain('owner@biz.com')
    const visitorHtml = mockSend.mock.calls.find(c => c[0].to === 'visitor@x.com')![0].html
    expect(visitorHtml).toContain('Tue, Jun 2')
    expect(visitorHtml).toContain('Thu, Jun 4')
  })

  it('attaches one .ics with a VEVENT per date when send_invites is on', async () => {
    await notifyBookings('bot-1', MANY, 'visitor@x.com', 'Pat', 'note')
    const att = mockSend.mock.calls[0][0].attachments[0]
    expect(att.filename).toBe('invites.ics')
    const ics = Buffer.from(att.content, 'base64').toString('utf-8')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  })

  it('omits attachments when send_invites is false', async () => {
    mockGetAvailability.mockResolvedValue({ slot_minutes: 30, send_invites: false })
    await notifyBookings('bot-1', MANY, 'visitor@x.com', 'Pat', 'note')
    for (const call of mockSend.mock.calls) expect(call[0].attachments).toBeUndefined()
  })
})
