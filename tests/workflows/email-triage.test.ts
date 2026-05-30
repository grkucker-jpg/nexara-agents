import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runEmailTriage } from '../../src/workflows/email-triage'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('email triage workflow', () => {
  it('classifies an email and returns structured triage result', async () => {
    // Agent loop call 1: Claude requests transform
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'transform',
          input: {
            input: { subject: 'App is broken', body: 'Login page crashes', from: 'user@co.com' },
            instruction: 'Classify and extract action items',
          },
        },
      ],
    })

    // Transform tool's internal Claude call
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: 'text',
          text: '{"category":"support","priority":"high","summary":"Login crash bug reported","action_items":["Investigate login crash"]}',
        },
      ],
    })

    // Agent loop call 2: end_turn with final result
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: '{"category":"support","priority":"high","summary":"Login crash bug reported","action_items":["Investigate login crash"]}',
        },
      ],
    })

    const result = await runEmailTriage({
      subject: 'App is broken',
      body: 'Login page crashes',
      from: 'user@co.com',
    })

    expect(result.output).toContain('support')
    expect(result.output).toContain('high')
  })
})
