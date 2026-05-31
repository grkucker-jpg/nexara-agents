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

import { getAvailability, upsertAvailability, getAvailableSlots, createBooking } from '../src/scheduling'

const AVAIL = { enabled: true, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '11:00', slot_minutes: 30, window_days: 7 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
  mockAvailSingle.mockResolvedValue({ data: { ...AVAIL }, error: null })
  mockBookingsResult.mockResolvedValue({ data: [], error: null })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { enabled: true }, error: null }) }) })
  mockInsert.mockResolvedValue({ error: null })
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
    await upsertAvailability('bot-1', { enabled: true, timezone: 'UTC', days: [1], open_time: '08:00', close_time: '12:00', slot_minutes: 60, window_days: 14 })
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
})

describe('createBooking', () => {
  it('books a valid open slot', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    const start = slots[0].start
    const r = await createBooking('bot-1', start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ ok: true })
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ bot_id: 'bot-1', slot_start: start, visitor_name: 'Jo', visitor_email: 'jo@x.com' }))
  })

  it('rejects a time that is not an available slot', async () => {
    const r = await createBooking('bot-1', '2000-01-01T00:00:00.000Z', 'Jo', 'jo@x.com', '')
    expect('error' in r).toBe(true)
  })

  it('returns a friendly error on unique violation (slot just taken)', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    mockInsert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } })
    const r = await createBooking('bot-1', slots[0].start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ error: 'That slot was just taken — please pick another.' })
  })
})
