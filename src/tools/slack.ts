import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface SlackSendInput {
  channel: string
  text: string
}

export function createSlackTool(): Tool {
  return {
    name: 'slack_send',
    description: 'Post a message to a Slack channel.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: {
          type: 'string',
          description: 'Channel name (e.g. #alerts) or channel ID',
        },
        text: { type: 'string', description: 'Message text to post' },
      },
      required: ['channel', 'text'],
    },
    async execute(rawInput: unknown) {
      const { channel, text } = rawInput as SlackSendInput
      const token = process.env.SLACK_BOT_TOKEN
      if (!token) throw new Error('SLACK_BOT_TOKEN not set')

      const res = await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channel, text }),
      })
      const data = (await res.json()) as { ok: boolean; error?: string }
      if (!data.ok) throw new Error(data.error ?? 'Slack error')
      return { ok: true, channel, text }
    },
  }
}
