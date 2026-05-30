import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockSelect = vi.fn()
const mockEq = vi.fn()
const mockOrder = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      insert: mockInsert,
      select: mockSelect,
    }),
  }),
}))

import { saveRun, getRuns } from '../src/runs'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockResolvedValue({ error: null })
  mockOrder.mockResolvedValue({ data: [{ id: '1', workflow: 'email-triage' }], error: null })
  mockEq.mockReturnValue({ order: mockOrder })
  mockSelect.mockReturnValue({ eq: mockEq })
})

describe('saveRun', () => {
  it('inserts a row with the user id, workflow, input, and output', async () => {
    await saveRun('user-123', 'email-triage', { subject: 'Hi' }, '{"category":"support"}')
    expect(mockInsert).toHaveBeenCalledWith({
      user_id: 'user-123',
      workflow: 'email-triage',
      input: { subject: 'Hi' },
      output: '{"category":"support"}',
    })
  })

  it('throws when Supabase returns an error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'insert failed' } })
    await expect(
      saveRun('user-123', 'email-triage', {}, '')
    ).rejects.toThrow('insert failed')
  })
})

describe('getRuns', () => {
  it('fetches runs scoped to the user id, newest first', async () => {
    const runs = await getRuns('user-123')
    expect(mockSelect).toHaveBeenCalled()
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123')
    expect(mockOrder).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(runs).toEqual([{ id: '1', workflow: 'email-triage' }])
  })

  it('throws when Supabase returns an error', async () => {
    mockOrder.mockResolvedValueOnce({ data: null, error: { message: 'select failed' } })
    await expect(getRuns('user-123')).rejects.toThrow('select failed')
  })
})
