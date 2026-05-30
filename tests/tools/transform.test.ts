import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createTransformTool } from '../../src/tools/transform'
import { createContext } from '../../src/engine/context'

const mockCreate = vi.fn()
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('transform tool', () => {
  it('returns parsed JSON when Gemini responds with a JSON string', async () => {
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: '{"industry":"SaaS","size":"50-200"}' } }],
    })

    const tool = createTransformTool()
    const result = await tool.execute(
      { input: { name: 'Acme' }, instruction: 'Extract industry and size' },
      createContext()
    )
    expect(result).toEqual({ industry: 'SaaS', size: '50-200' })
  })

  it('returns raw string when Gemini responds with non-JSON', async () => {
    mockCreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'This is a summary.' } }],
    })

    const tool = createTransformTool()
    const result = await tool.execute(
      { input: { body: 'email text' }, instruction: 'Summarize' },
      createContext()
    )
    expect(result).toBe('This is a summary.')
  })
})
