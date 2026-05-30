import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    auth: { getUser: mockGetUser },
  }),
}))

import { requireAuth } from '../src/auth'

function mockRes() {
  const res: any = {}
  res.status = vi.fn().mockReturnValue(res)
  res.json = vi.fn().mockReturnValue(res)
  return res
}

beforeEach(() => vi.clearAllMocks())

describe('requireAuth', () => {
  it('attaches userId and calls next when token is valid', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'user-123' } }, error: null })
    const req: any = { headers: { authorization: 'Bearer good-token' } }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(mockGetUser).toHaveBeenCalledWith('good-token')
    expect(req.userId).toBe('user-123')
    expect(next).toHaveBeenCalled()
    expect(res.status).not.toHaveBeenCalled()
  })

  it('returns 401 when no Authorization header is present', async () => {
    const req: any = { headers: {} }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(next).not.toHaveBeenCalled()
  })

  it('returns 401 when the token is invalid', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'bad token' } })
    const req: any = { headers: { authorization: 'Bearer bad-token' } }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(next).not.toHaveBeenCalled()
  })
})
