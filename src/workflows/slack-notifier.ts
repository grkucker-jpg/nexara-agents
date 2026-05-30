import 'dotenv/config'
import { ToolRegistry } from '../tools/registry'
import { createTransformTool } from '../tools/transform'
import { createSlackTool } from '../tools/slack'
import { runWorkflow } from '../engine/agent'

export interface NotifierInput {
  event_type: string
  data: Record<string, unknown>
}

export async function runSlackNotifier(input: NotifierInput) {
  const channel = process.env.SLACK_DEFAULT_CHANNEL ?? '#alerts'
  const registry = new ToolRegistry()
  registry.register(createTransformTool())
  registry.register(createSlackTool())

  return runWorkflow(
    {
      name: 'slack-notifier',
      goal: `Notify the team about this event on Slack.
1. Use transform to format a clear, concise Slack message about the event. Keep it under 200 characters. Be friendly and specific.
2. Use slack_send to post the message to channel "${channel}".
3. Confirm the message was sent.`,
      tools: ['transform', 'slack_send'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
