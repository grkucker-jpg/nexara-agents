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
      goal: `Notify the team in exactly 2 steps, then stop.
Step 1: Call transform ONCE with the event input and instruction: "Write a short friendly Slack notification (under 200 chars) about this event. Return only the message text, no JSON."
Step 2: Call slack_send ONCE with the message text from step 1 and channel "${channel}".
After step 2, return "Message sent to ${channel}." Do not call any more tools.`,
      tools: ['transform', 'slack_send'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
