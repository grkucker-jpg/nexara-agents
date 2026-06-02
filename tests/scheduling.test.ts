import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockAvailSingle = vi.fn()
const mockBookingsResult = vi.fn()
const mockUpsert = vi.fn()
const mockInsert = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'availability') {
        return {
          select: () => ({ eq: () => ({ single: mockAvailSingle }) }),
          upsert: mockUpsert,
        }
      }
      return {
        // bookings query chains .eq('bot_id').eq('status').gte('slot_start')
        select: () => ({ eq: () => ({ eq: () => ({ gte: () => mockBookingsResult() }) }) }),
        insert: mockInsert,
      }
    },
  }),
}))

import { getAvailability, upsertAvailability, getAvailableSlots, createBooking, createBookings } from '../src/scheduling'

const AVAIL = { enabled: true, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '11:00', slot_minutes: 30, window_days: 7, send_invites: true, multi_day: false }

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
  mockAvailSingle.mockResolvedValue({ data: { ...AVAIL }, error: null })
  mockBookingsResult.mockResolvedValue({ data: [], error: null })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { enabled: true }, error: null }) }) })
  mockInsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'bk-1' }, error: null }) }) })
})

afterEach(() => { vi.useRealTimers() })

describe('getAvailability', () => {
  it('returns the row for the bot', async () => {
    const a = await getAvailability('bot-1')
    expect(a?.enabled).toBe(true)
    expect(a?.slot_minutes).toBe(30)
  })
  it('returns null when no row exists', async () => {
    mockAvailSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    expect(await getAvailability('bot-1')).toBeNull()
  })
})

describe('upsertAvailability', () => {
  it('upserts on bot_id', async () => {
    await upsertAvailability('bot-1', { enabled: true, timezone: 'UTC', days: [1], open_time: '08:00', close_time: '12:00', slot_minutes: 60, window_days: 14, send_invites: true, multi_day: true })
    const arg = mockUpsert.mock.calls[0]
    expect(arg[0]).toMatchObject({ bot_id: 'bot-1', enabled: true, timezone: 'UTC', slot_minutes: 60 })
    expect(arg[1]).toEqual({ onConflict: 'bot_id' })
  })
})

describe('getAvailableSlots', () => {
  it('returns disabled when availability is off', async () => {
    mockAvailSingle.mockResolvedValueOnce({ data: { ...AVAIL, enabled: false }, error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.enabled).toBe(false)
    expect(r.slots).toEqual([])
  })

  it('generates slots on open weekdays within hours, stepped by slot_minutes', async () => {
    const r = await getAvailableSlots('bot-1')
    expect(r.enabled).toBe(true)
    expect(r.slots.length).toBeGreaterThan(0)
    expect(r.slots[0].start).toMatch(/\d{4}-\d{2}-\d{2}T/)
    expect(typeof r.slots[0].label).toBe('string')
  })

  it('excludes already-booked slots', async () => {
    const all = await getAvailableSlots('bot-1')
    const firstStart = all.slots[0].start
    mockBookingsResult.mockResolvedValueOnce({ data: [{ slot_start: firstStart }], error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.slots.find(s => s.start === firstStart)).toBeUndefined()
  })

  it('returns no slots when there are no open weekdays in range', async () => {
    mockAvailSingle.mockResolvedValueOnce({ data: { ...AVAIL, days: [] }, error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.slots).toEqual([])
  })

  it('returns only the requested date\'s slots when a date is given', async () => {
    // now = Mon 2026-06-01 08:00 ET; AVAIL is Mon-Fri 09:00-11:00, 30min. Tue 2026-06-02 → 4 slots, all that day.
    const r = await getAvailableSlots('bot-1', '2026-06-02')
    expect(r.slots.length).toBe(4)
    expect(r.slots.every(s => s.label.includes('Jun 2'))).toBe(true)
  })

  it('returns no slots for a date on a closed weekday', async () => {
    // Sat 2026-06-06 is not in days [1..5]
    const r = await getAvailableSlots('bot-1', '2026-06-06')
    expect(r.slots).toEqual([])
  })

  it('returns no slots for a date beyond the booking window', async () => {
    const r = await getAvailableSlots('bot-1', '2026-12-01')
    expect(r.slots).toEqual([])
  })
})

describe('createBooking', () => {
  it('books a valid open slot', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    const start = slots[0].start
    const r = await createBooking('bot-1', start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ ok: true, id: 'bk-1' })
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ bot_id: 'bot-1', slot_start: start, visitor_name: 'Jo', visitor_email: 'jo@x.com' }))
  })

  it('rejects a time that is not an available slot', async () => {
    const r = await createBooking('bot-1', '2000-01-01T00:00:00.000Z', 'Jo', 'jo@x.com', '')
    expect('error' in r).toBe(true)
  })

  it('returns a friendly error on unique violation (slot just taken)', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    mockInsert.mockReturnValueOnce({ select: () => ({ single: () => Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }) }) })
    const r = await createBooking('bot-1', slots[0].start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ error: 'That slot was just taken — please pick another.' })
  })
})

describe('createBookings (multi-date)', () => {
  it('books every valid slot', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    const r = await createBookings('bot-1', [slots[0].start, slots[1].start], 'Jo', 'jo@x.com', '')
    expect(r.failed).toEqual([])
    expect(r.booked.map(b => b.start)).toEqual([slots[0].start, slots[1].start])
    expect(r.booked.every(b => b.id === 'bk-1')).toBe(true)
  })

  it('books the available slots and reports the conflicted one', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    mockInsert
      .mockReturnValueOnce({ select: () => ({ single: () => Promise.resolve({ data: { id: 'bk-1' }, error: null }) }) })
      .mockReturnValueOnce({ select: () => ({ single: () => Promise.resolve({ data: null, error: { code: '23505', message: 'dup' } }) }) })
    const r = await createBookings('bot-1', [slots[0].start, slots[1].start], 'Jo', 'jo@x.com', '')
    expect(r.booked.map(b => b.start)).toEqual([slots[0].start])
    expect(r.failed.map(f => f.start)).toEqual([slots[1].start])
  })

  it('de-duplicates and caps at 6 slots', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    const many = slots.slice(0, 8).map(s => s.start).concat([slots[0].start])
    const r = await createBookings('bot-1', many, 'Jo', 'jo@x.com', '')
    expect(r.booked.length).toBe(6)
  })
})
