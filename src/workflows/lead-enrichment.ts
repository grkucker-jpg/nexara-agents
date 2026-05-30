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
      goal: `Enrich this lead in exactly 2 steps, then stop.
Step 1: Call http_get ONCE with url "https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(input.company)}".
Step 2: Call transform ONCE with the full http_get result as input and this instruction: "From this company data, extract domain and industry of the first result. Combine with the lead data ${JSON.stringify(input)} and return only raw JSON with fields: name, email, company, domain, industry, description (one sentence about the company)."
After step 2, return the JSON result immediately. Do not call any more tools.`,
      tools: ['http_get', 'transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
