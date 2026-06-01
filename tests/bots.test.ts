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

import { getBotByUser, upsertBot, getBotById, getBotStyle } from '../src/bots'

const FULL = { id: 'bot-1', name: 'Acme', knowledge: 'K', user_id: 'user-1', accent_color: '#7C3AED', header_text: 'Chat with us', auto_followup: true, greeting: 'Hi! How can I help?', phone: '', contact_email: '', suggested_questions: '', theme: 'auto' }

beforeEach(() => {
  vi.clearAllMocks()
  mockSelectEqSingle.mockResolvedValue({ data: { ...FULL }, error: null })
  mockEq.mockReturnValue({ single: mockSelectEqSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { ...FULL }, error: null }) }) })
})

describe('getBotByUser', () => {
  it('selects the bot scoped to the user id', async () => {
    const bot = await getBotByUser('user-1')
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(bot).toEqual(FULL)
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
    expect(bot).toEqual(FULL)
  })
})

describe('getBotStyle', () => {
  it('returns only public styling fields by bot id', async () => {
    mockSelectEqSingle.mockResolvedValueOnce({ data: { name: 'Acme', accent_color: '#FF0000', header_text: 'Hello', greeting: 'Hey' }, error: null })
    const style = await getBotStyle('bot-1')
    expect(mockSelect).toHaveBeenCalledWith('name, accent_color, header_text, greeting')
    expect(style).toEqual({ name: 'Acme', accent_color: '#FF0000', header_text: 'Hello', greeting: 'Hey' })
  })

  it('returns null when the bot does not exist', async () => {
    mockSelectEqSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    expect(await getBotStyle('nope')).toBeNull()
  })
})

describe('upsertBot', () => {
  it('upserts the bot row with all fields on user_id conflict', async () => {
    await upsertBot('user-1', 'Acme', 'some knowledge', '#123456', 'Talk to Acme', true, 'Hey there!', '555-1234', 'hi@acme.com', 'Q1\nQ2', 'light')
    expect(mockUpsert).toHaveBeenCalledWith(
      { user_id: 'user-1', name: 'Acme', knowledge: 'some knowledge', accent_color: '#123456', header_text: 'Talk to Acme', auto_followup: true, greeting: 'Hey there!', phone: '555-1234', contact_email: 'hi@acme.com', suggested_questions: 'Q1\nQ2', theme: 'light' },
      { onConflict: 'user_id' }
    )
  })
})
