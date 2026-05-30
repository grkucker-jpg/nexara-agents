import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createSlackTool } from '../../src/tools/slack'
import { createContext } from '../../src/engine/context'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

beforeEach(() => vi.clearAllMocks())

describe('slack_send tool', () => {
  it('posts a message and returns confirmation', async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ ok: true }),
    })

    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token'
    const tool = createSlackTool()
    const result = await tool.execute(
      { channel: '#alerts', text: 'New signup!' },
      createContext()
    )
    expect(result).toEqual({ ok: true, channel: '#alerts', text: 'New signup!' })
    expect(mockFetch).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('throws when Slack returns ok: false', async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ ok: false, error: 'channel_not_found' }),
    })

    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token'
    const tool = createSlackTool()
    await expect(
      tool.execute({ channel: '#bad', text: 'test' }, createContext())
    ).rejects.toThrow('channel_not_found')
  })

  it('throws when SLACK_BOT_TOKEN is not set', async () => {
    const saved = process.env.SLACK_BOT_TOKEN
    delete process.env.SLACK_BOT_TOKEN

    const tool = createSlackTool()
    await expect(
      tool.execute({ channel: '#alerts', text: 'test' }, createContext())
    ).rejects.toThrow('SLACK_BOT_TOKEN not set')

    process.env.SLACK_BOT_TOKEN = saved
  })
})
