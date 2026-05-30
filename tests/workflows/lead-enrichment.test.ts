import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runLeadEnrichment } from '../../src/workflows/lead-enrichment'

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

describe('lead enrichment workflow', () => {
  it('enriches a lead by fetching company data and transforming it', async () => {
    // Agent loop call 1: Gemini requests http_get
    mockCreate.mockResolvedValueOnce({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_1', type: 'function',
            function: { name: 'http_get', arguments: '{"url":"https://autocomplete.clearbit.com/v1/companies/suggest?query=Acme"}' },
          }],
        },
      }],
    })

    // Agent loop call 2: Gemini requests transform
    mockCreate.mockResolvedValueOnce({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_2', type: 'function',
            function: { name: 'transform', arguments: '{"input":[{"name":"Acme Corp","domain":"acme.com"}],"instruction":"Extract domain, industry, and description"}' },
          }],
        },
      }],
    })

    // Transform tool internal Gemini call (gemini-2.0-flash-lite)
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: '{"domain":"acme.com","industry":"SaaS","description":"Acme builds B2B software"}' } }],
    })

    // Agent loop call 3: end result
    mockCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: '{"name":"Jane","email":"jane@acme.com","company":"Acme","domain":"acme.com","industry":"SaaS","description":"Acme builds B2B software"}', tool_calls: null } }],
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify([{ name: 'Acme Corp', domain: 'acme.com' }]),
    }))

    const result = await runLeadEnrichment({ name: 'Jane', email: 'jane@acme.com', company: 'Acme' })
    expect(result.output).toContain('acme.com')
    expect(result.output).toContain('SaaS')
  })
})
