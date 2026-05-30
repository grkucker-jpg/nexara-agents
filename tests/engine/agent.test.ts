import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runWorkflow } from '../../src/engine/agent'
import { ToolRegistry } from '../../src/tools/registry'
import type { Workflow } from '../../src/engine/workflow'

const mockCreate = vi.fn()

vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } },
  })),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('runWorkflow', () => {
  it('returns output when Gemini responds with stop immediately', async () => {
    mockCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: 'All done.', tool_calls: null } }],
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

  it('executes a tool call and feeds result back', async () => {
    mockCreate
      .mockResolvedValueOnce({
        choices: [{
          finish_reason: 'tool_calls',
          message: {
            content: null,
            tool_calls: [{
              id: 'call_1',
              type: 'function',
              function: { name: 'echo', arguments: '{"value":42}' },
            }],
          },
        }],
      })
      .mockResolvedValueOnce({
        choices: [{ finish_reason: 'stop', message: { content: 'Got 42', tool_calls: null } }],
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

  it('handles unknown tool without crashing', async () => {
    mockCreate
      .mockResolvedValueOnce({
        choices: [{
          finish_reason: 'tool_calls',
          message: {
            content: null,
            tool_calls: [{
              id: 'call_2',
              type: 'function',
              function: { name: 'nonexistent', arguments: '{}' },
            }],
          },
        }],
      })
      .mockResolvedValueOnce({
        choices: [{ finish_reason: 'stop', message: { content: 'Handled error', tool_calls: null } }],
      })

    const result = await runWorkflow(
      { name: 'test', goal: 'test', tools: [], input: {} },
      new ToolRegistry()
    )
    expect(result.output).toBe('Handled error')
  })

  it('throws after exceeding max iterations', async () => {
    mockCreate.mockResolvedValue({
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_loop',
            type: 'function',
            function: { name: 'noop', arguments: '{}' },
          }],
        },
      }],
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
