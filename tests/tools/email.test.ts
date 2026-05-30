import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createEmailTool } from '../../src/tools/email'
import { createContext } from '../../src/engine/context'

const mockSend = vi.fn()
vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('email_send tool', () => {
  it('sends an email and returns confirmation', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'msg_123' }, error: null })

    const tool = createEmailTool()
    const result = await tool.execute(
      { to: 'user@example.com', subject: 'Hello', body: 'Hi there' },
      createContext()
    )
    expect(result).toEqual({ ok: true, id: 'msg_123' })
    expect(mockSend).toHaveBeenCalledWith({
      from: expect.stringContaining('@'),
      to: 'user@example.com',
      subject: 'Hello',
      html: 'Hi there',
    })
  })

  it('throws when Resend returns an error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'Invalid API key' } })

    const tool = createEmailTool()
    await expect(
      tool.execute(
        { to: 'user@example.com', subject: 'Hi', body: 'Test' },
        createContext()
      )
    ).rejects.toThrow('Invalid API key')
  })
})
