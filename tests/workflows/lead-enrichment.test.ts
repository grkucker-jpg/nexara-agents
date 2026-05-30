import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runLeadEnrichment } from '../../src/workflows/lead-enrichment'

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

describe('lead enrichment workflow', () => {
  it('enriches a lead by fetching company data and transforming it', async () => {
    // Agent loop call 1: Claude requests http_get
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'http_get',
          input: { url: 'https://autocomplete.clearbit.com/v1/companies/suggest?query=Acme' },
        },
      ],
    })

    // Agent loop call 2: Claude requests transform (after seeing http_get result)
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_2',
          name: 'transform',
          input: {
            input: [{ name: 'Acme Corp', domain: 'acme.com' }],
            instruction: 'Extract domain, industry, and description',
          },
        },
      ],
    })

    // Transform tool's internal Claude call (claude-haiku)
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: '{"domain":"acme.com","industry":"SaaS","description":"Acme builds B2B software"}' }],
    })

    // Agent loop call 3: Claude responds with final enriched result
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: '{"name":"Jane","email":"jane@acme.com","company":"Acme","domain":"acme.com","industry":"SaaS","description":"Acme builds B2B software"}',
        },
      ],
    })

    // Mock fetch for the http_get Clearbit call
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify([{ name: 'Acme Corp', domain: 'acme.com' }]),
    }))

    const result = await runLeadEnrichment({
      name: 'Jane',
      email: 'jane@acme.com',
      company: 'Acme',
    })

    expect(result.output).toContain('acme.com')
    expect(result.output).toContain('SaaS')
  })
})
