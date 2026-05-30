import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockUpsert = vi.fn()
const mockSelectEqSingle = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      upsert: mockUpsert,
      select: mockSelect,
    }),
  }),
}))

import { getBotByUser, upsertBot, getBotById } from '../src/bots'

beforeEach(() => {
  vi.clearAllMocks()
  mockSelectEqSingle.mockResolvedValue({ data: { id: 'bot-1', name: 'Acme', knowledge: 'K', user_id: 'user-1' }, error: null })
  mockEq.mockReturnValue({ single: mockSelectEqSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'bot-1' }, error: null }) }) })
})

describe('getBotByUser', () => {
  it('selects the bot scoped to the user id', async () => {
    const bot = await getBotByUser('user-1')
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(bot).toEqual({ id: 'bot-1', name: 'Acme', knowledge: 'K', user_id: 'user-1' })
  })

  it('returns null when no bot exists', async () => {
    mockSelectEqSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    const bot = await getBotByUser('user-1')
    expect(bot).toBeNull()
  })
})

describe('getBotById', () => {
  it('selects a bot by its public id', async () => {
    const bot = await getBotById('bot-1')
    expect(mockEq).toHaveBeenCalledWith('id', 'bot-1')
    expect(bot).toEqual({ id: 'bot-1', name: 'Acme', knowledge: 'K', user_id: 'user-1' })
  })
})

describe('upsertBot', () => {
  it('upserts the bot row on user_id conflict', async () => {
    await upsertBot('user-1', 'Acme', 'some knowledge')
    expect(mockUpsert).toHaveBeenCalledWith(
      { user_id: 'user-1', name: 'Acme', knowledge: 'some knowledge' },
      { onConflict: 'user_id' }
    )
  })
})
