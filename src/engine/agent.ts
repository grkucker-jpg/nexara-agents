import OpenAI from 'openai'
import 'dotenv/config'
import type { Workflow, RunResult } from './workflow'
import { createContext } from './context'
import type { ToolRegistry } from '../tools/registry'

const MAX_ITERATIONS = 10

function createClient(): OpenAI {
  return new OpenAI({
    apiKey: process.env.GEMINI_API_KEY ?? '',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  })
}

export async function runWorkflow(
  workflow: Workflow,
  registry: ToolRegistry,
  client?: OpenAI
): Promise<RunResult> {
  const openai = client ?? createClient()
  const ctx = createContext()

  const tools: OpenAI.Chat.ChatCompletionTool[] = workflow.tools
    .map(name => registry.get(name))
    .filter((t): t is NonNullable<typeof t> => t !== undefined)
    .map(tool => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema,
      },
    }))

  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    {
      role: 'user',
      content: `Goal: ${workflow.goal}\n\nInput:\n${JSON.stringify(workflow.input, null, 2)}`,
    },
  ]

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await openai.chat.completions.create({
      model: 'gemini-2.0-flash',
      messages,
      tools: tools.length > 0 ? tools : undefined,
    })

    const message = response.choices[0].message
    const finishReason = response.choices[0].finish_reason

    if (finishReason === 'stop' || !message.tool_calls?.length) {
      return {
        output: message.content ?? '',
        context: ctx,
      }
    }

    messages.push(message)

    for (const toolCall of message.tool_calls) {
      if (toolCall.type !== 'function') continue
      console.log(`[tool:call] ${toolCall.function.name}`, toolCall.function.arguments)
      const tool = registry.get(toolCall.function.name)

      let content: string
      if (!tool) {
        content = JSON.stringify({ error: `Unknown tool: ${toolCall.function.name}` })
      } else {
        try {
          let input: unknown
          try { input = JSON.parse(toolCall.function.arguments) } catch { input = {} }
          const result = await tool.execute(input, ctx)
          content = JSON.stringify(result)
          console.log(`[tool:result] ${toolCall.function.name}`, content)
        } catch (err) {
          content = JSON.stringify({ error: err instanceof Error ? err.message : 'Unknown error' })
        }
      }

      messages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content,
      })
    }
  }

  throw new Error(`Workflow exceeded max iterations (${MAX_ITERATIONS})`)
}
