import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runSlackNotifier } from '../../src/workflows/slack-notifier'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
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

    // Agent loop call 1: Claude requests transform
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'transform',
          input: {
            input: { event_type: 'new_signup', data: { email: 'user@co.com' } },
            instruction: 'Format as a friendly Slack message',
          },
        },
      ],
    })

    // Transform tool's internal Claude call
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'New signup: user@co.com' }],
    })

    // Agent loop call 2: Claude requests slack_send
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_2',
          name: 'slack_send',
          input: { channel: '#alerts', text: 'New signup: user@co.com' },
        },
      ],
    })

    // Mock fetch for Slack API
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      json: async () => ({ ok: true }),
    }))

    // Agent loop call 3: end_turn
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'Message posted to #alerts successfully.' }],
    })

    const result = await runSlackNotifier({
      event_type: 'new_signup',
      data: { email: 'user@co.com' },
    })

    expect(result.output).toContain('#alerts')
  })
})
