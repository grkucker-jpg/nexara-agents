import { ToolRegistry } from '../tools/registry'
import { createTransformTool } from '../tools/transform'
import { runWorkflow } from '../engine/agent'

export interface EmailInput {
  subject: string
  body: string
  from: string
}

export async function runEmailTriage(input: EmailInput) {
  const registry = new ToolRegistry()
  registry.register(createTransformTool())

  return runWorkflow(
    {
      name: 'email-triage',
      goal: `Triage this email in ONE step. Call transform ONCE with the full email input and this exact instruction: "Return a JSON object with: category (one of: support, sales, spam, internal), priority (one of: high, medium, low), summary (one sentence), action_items (array of strings). Return only raw JSON, no explanation." Then return the JSON result you received. Do not call transform more than once.`,
      tools: ['transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
