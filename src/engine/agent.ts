import Anthropic from '@anthropic-ai/sdk'
import 'dotenv/config'
import type { Workflow, RunResult } from './workflow'
import { createContext } from './context'
import type { ToolRegistry } from '../tools/registry'

const MAX_ITERATIONS = 10

export async function runWorkflow(
  workflow: Workflow,
  registry: ToolRegistry,
  client?: Anthropic
): Promise<RunResult> {
  const anthropic = client ?? new Anthropic()
  const ctx = createContext()

  const tools: Anthropic.Tool[] = workflow.tools
    .map(name => registry.get(name))
    .filter((t): t is NonNullable<typeof t> => t !== undefined)
    .map(tool => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema as any,
    }))

  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `Goal: ${workflow.goal}\n\nInput:\n${JSON.stringify(workflow.input, null, 2)}`,
    },
  ]

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      tools,
      messages,
    })

    const toolUseBlocks = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
    )

    if (response.stop_reason === 'end_turn' || toolUseBlocks.length === 0) {
      const textBlock = response.content.find(b => b.type === 'text')
      return {
        output: textBlock?.type === 'text' ? textBlock.text : '',
        context: ctx,
      }
    }

    messages.push({ role: 'assistant', content: response.content })

    const toolResults: Anthropic.ToolResultBlockParam[] = []
    for (const block of toolUseBlocks) {
      console.log(`[tool:call] ${block.name}`, JSON.stringify(block.input))
      const tool = registry.get(block.name)
      if (!tool) {
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          is_error: true,
          content: `Unknown tool: ${block.name}`,
        })
        continue
      }
      try {
        const result = await tool.execute(block.input, ctx)
        console.log(`[tool:result] ${block.name}`, JSON.stringify(result))
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: JSON.stringify(result),
        })
      } catch (err) {
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          is_error: true,
          content: err instanceof Error ? err.message : 'Unknown error',
        })
      }
    }

    messages.push({ role: 'user', content: toolResults })
  }

  throw new Error(`Workflow exceeded max iterations (${MAX_ITERATIONS})`)
}
