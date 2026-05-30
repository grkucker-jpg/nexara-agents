import type { Context } from './context'

export interface Tool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  execute: (input: unknown, ctx: Context) => Promise<unknown>
}

export interface Workflow {
  name: string
  goal: string
  tools: string[]
  input: Record<string, unknown>
}

export interface RunResult {
  output: string
  context: Context
}
