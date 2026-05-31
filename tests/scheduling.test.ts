import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSingle = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()
const mockUpsert = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: mockSelect, upsert: mockUpsert }),
  }),
}))

import { getAvailability, upsertAvailability } from '../src/scheduling'

beforeEach(() => {
  vi.clearAllMocks()
  mockSingle.mockResolvedValue({ data: { enabled: true, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '17:00', slot_minutes: 30, window_days: 30 }, error: null })
  mockEq.mockReturnValue({ single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { enabled: true }, error: null }) }) })
})

describe('getAvailability', () => {
  it('returns the row for the bot', async () => {
    const a = await getAvailability('bot-1')
    expect(mockEq).toHaveBeenCalledWith('bot_id', 'bot-1')
    expect(a?.enabled).toBe(true)
    expect(a?.slot_minutes).toBe(30)
  })
  it('returns null when no row exists', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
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
