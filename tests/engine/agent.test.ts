import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runWorkflow } from '../../src/engine/agent'
import { ToolRegistry } from '../../src/tools/registry'
import type { Workflow } from '../../src/engine/workflow'

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('runWorkflow', () => {
  it('returns output when Claude responds with end_turn immediately', async () => {
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'All done.' }],
    })

    const workflow: Workflow = {
      name: 'test',
      goal: 'Do something',
      tools: [],
      input: {},
    }

    const result = await runWorkflow(workflow, new ToolRegistry())
    expect(result.output).toBe('All done.')
    expect(mockCreate).toHaveBeenCalledTimes(1)
  })

  it('executes a tool call and feeds result back to Claude', async () => {
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'echo', input: { value: 42 } },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Got 42' }],
      })

    const registry = new ToolRegistry()
    registry.register({
      name: 'echo',
      description: 'Echoes value',
      inputSchema: { type: 'object' },
      execute: async (input: unknown) => ({ echoed: (input as any).value }),
    })

    const workflow: Workflow = {
      name: 'test',
      goal: 'Echo a value',
      tools: ['echo'],
      input: {},
    }

    const result = await runWorkflow(workflow, registry)
    expect(result.output).toBe('Got 42')
    expect(mockCreate).toHaveBeenCalledTimes(2)
  })

  it('returns error result for unknown tool without crashing', async () => {
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'tu_2', name: 'nonexistent', input: {} },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Handled error' }],
      })

    const result = await runWorkflow(
      { name: 'test', goal: 'test', tools: [], input: {} },
      new ToolRegistry()
    )
    expect(result.output).toBe('Handled error')
  })

  it('throws after exceeding max iterations', async () => {
    mockCreate.mockResolvedValue({
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 'tu_loop', name: 'noop', input: {} }],
    })

    const registry = new ToolRegistry()
    registry.register({
      name: 'noop',
      description: 'Does nothing',
      inputSchema: { type: 'object' },
      execute: async () => null,
    })

    await expect(
      runWorkflow({ name: 'test', goal: 'loop', tools: ['noop'], input: {} }, registry)
    ).rejects.toThrow('max iterations')
  })
})
