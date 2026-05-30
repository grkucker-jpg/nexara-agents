import { describe, it, expect } from 'vitest'
import type { Tool } from '../../src/engine/workflow'
import type { Context } from '../../src/engine/context'
import { ToolRegistry } from '../../src/tools/registry'

const mockTool: Tool = {
  name: 'echo',
  description: 'Echoes input',
  inputSchema: { type: 'object' },
  execute: async (input: unknown, _ctx: Context) => input,
}

describe('ToolRegistry', () => {
  it('returns undefined for unknown tool', () => {
    const r = new ToolRegistry()
    expect(r.get('unknown')).toBeUndefined()
  })

  it('returns a registered tool by name', () => {
    const r = new ToolRegistry()
    r.register(mockTool)
    expect(r.get('echo')).toBe(mockTool)
  })

  it('lists all registered tools', () => {
    const r = new ToolRegistry()
    r.register(mockTool)
    expect(r.list()).toHaveLength(1)
    expect(r.list()[0].name).toBe('echo')
  })
})
