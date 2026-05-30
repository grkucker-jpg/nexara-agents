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
      goal: `Triage this email.
Use transform to analyse it and return a JSON object with:
- category: one of "support" | "sales" | "spam" | "internal"
- priority: one of "high" | "medium" | "low"
- summary: one sentence describing the email
- action_items: array of strings listing any required actions (empty array if none)`,
      tools: ['transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
