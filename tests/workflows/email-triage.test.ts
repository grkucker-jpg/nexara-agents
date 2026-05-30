import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runEmailTriage } from '../../src/workflows/email-triage'

const mockCreate = vi.fn()
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('email triage workflow', () => {
  it('classifies an email and returns structured triage result', async () => {
    // Agent loop call 1: Gemini requests transform
    mockCreate.mockResolvedValueOnce({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_1', type: 'function',
            function: { name: 'transform', arguments: '{"input":{"subject":"App is broken","body":"Login page crashes","from":"user@co.com"},"instruction":"Classify and extract action items"}' },
          }],
        },
      }],
    })

    // Transform tool internal call
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: '{"category":"support","priority":"high","summary":"Login crash bug reported","action_items":["Investigate login crash"]}' } }],
    })

    // Agent loop call 2: end result
    mockCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: '{"category":"support","priority":"high","summary":"Login crash bug reported","action_items":["Investigate login crash"]}', tool_calls: null } }],
    })

    const result = await runEmailTriage({ subject: 'App is broken', body: 'Login page crashes', from: 'user@co.com' })
    expect(result.output).toContain('support')
    expect(result.output).toContain('high')
  })
})
