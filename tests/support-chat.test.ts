import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreate = vi.fn()
vi.mock('../src/groq', () => ({
  createGroqClient: () => ({ chat: { completions: { create: mockCreate } } }),
}))

import { answer } from '../src/support-chat'

beforeEach(() => vi.clearAllMocks())

describe('answer', () => {
  it('includes the knowledge in the system prompt and returns the reply', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: 'We are open 9-5.' } }] })

    const reply = await answer('Acme', 'Hours: 9-5 Mon-Fri.', [
      { role: 'user', content: 'What are your hours?' },
    ])

    expect(reply).toBe('We are open 9-5.')
    const callArg = mockCreate.mock.calls[0][0]
    const systemMsg = callArg.messages.find((m: any) => m.role === 'system')
    expect(systemMsg.content).toContain('Hours: 9-5 Mon-Fri.')
    expect(systemMsg.content).toContain('Acme')
  })

  it('returns empty string when the model returns no content', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: null } }] })
    const reply = await answer('Acme', 'K', [{ role: 'user', content: 'hi' }])
    expect(reply).toBe('')
  })
})
