import { ToolRegistry } from '../tools/registry'
import { createHttpTools } from '../tools/http'
import { createTransformTool } from '../tools/transform'
import { runWorkflow } from '../engine/agent'

export interface LeadInput {
  name: string
  email: string
  company: string
}

export async function runLeadEnrichment(input: LeadInput) {
  const registry = new ToolRegistry()
  for (const tool of createHttpTools()) registry.register(tool)
  registry.register(createTransformTool())

  return runWorkflow(
    {
      name: 'lead-enrichment',
      goal: `Enrich this lead with company data.
1. Use http_get to fetch https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(input.company)} to get company suggestions.
2. Use transform to extract the company domain, industry, and a 1-sentence description from the first result.
3. Return a JSON object with fields: name, email, company, domain, industry, description.`,
      tools: ['http_get', 'transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
