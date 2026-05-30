import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runSlackNotifier } from '../../src/workflows/slack-notifier'

const mockCreate = vi.fn()
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('slack notifier workflow', () => {
  it('formats an event message and posts it to Slack', async () => {
    process.env.SLACK_BOT_TOKEN = 'xoxb-test'
    process.env.SLACK_DEFAULT_CHANNEL = '#alerts'

    // Agent loop call 1: Gemini requests transform
    mockCreate.mockResolvedValueOnce({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_1', type: 'function',
            function: { name: 'transform', arguments: '{"input":{"event_type":"new_signup","data":{"email":"user@co.com"}},"instruction":"Format as a friendly Slack message"}' },
          }],
        },
      }],
    })

    // Transform tool internal call
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'New signup: user@co.com' } }],
    })

    // Agent loop call 2: Gemini requests slack_send
    mockCreate.mockResolvedValueOnce({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_2', type: 'function',
            function: { name: 'slack_send', arguments: '{"channel":"#alerts","text":"New signup: user@co.com"}' },
          }],
        },
      }],
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      json: async () => ({ ok: true }),
    }))

    // Agent loop call 3: end result
    mockCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: 'Message posted to #alerts successfully.', tool_calls: null } }],
    })

    const result = await runSlackNotifier({ event_type: 'new_signup', data: { email: 'user@co.com' } })
    expect(result.output).toContain('#alerts')
  })
})
