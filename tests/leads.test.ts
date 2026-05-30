import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockOrder = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => ({
      insert: mockInsert,
      select: mockSelect,
      _table: table,
    }),
  }),
}))

import { saveLead, getLeadsByUser } from '../src/leads'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockResolvedValue({ error: null })
  mockOrder.mockResolvedValue({ data: [{ id: 'l1', email: 'a@b.com' }], error: null })
  mockEq.mockReturnValue({ order: mockOrder })
  mockSelect.mockReturnValue({ eq: mockEq })
})

describe('saveLead', () => {
  it('inserts a lead with bot_id, email, message', async () => {
    await saveLead('bot-1', 'visitor@x.com', 'pricing question')
    expect(mockInsert).toHaveBeenCalledWith({
      bot_id: 'bot-1',
      email: 'visitor@x.com',
      message: 'pricing question',
    })
  })

  it('throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'insert failed' } })
    await expect(saveLead('bot-1', 'v@x.com', '')).rejects.toThrow('insert failed')
  })
})

describe('getLeadsByUser', () => {
  it('returns leads joined through the user bot, newest first', async () => {
    const leads = await getLeadsByUser('user-1')
    expect(mockSelect).toHaveBeenCalled()
    expect(mockEq).toHaveBeenCalledWith('bots.user_id', 'user-1')
    expect(mockOrder).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(leads).toEqual([{ id: 'l1', email: 'a@b.com' }])
  })
})
