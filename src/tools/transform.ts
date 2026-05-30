import Anthropic from '@anthropic-ai/sdk'
import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface TransformInput {
  input: unknown
  instruction: string
}

export function createTransformTool(client?: Anthropic): Tool {
  const anthropic = client ?? new Anthropic()
  return {
    name: 'transform',
    description:
      'Use AI to extract or reshape data. Provide the source data and a natural language instruction. Returns JSON when possible, plain text otherwise.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { description: 'The data to extract from or reshape' },
        instruction: {
          type: 'string',
          description: 'What to extract or how to reshape the data',
        },
      },
      required: ['input', 'instruction'],
    },
    async execute(rawInput: unknown) {
      const { input, instruction } = rawInput as TransformInput
      const response = await anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: `${instruction}\n\nData:\n${JSON.stringify(input, null, 2)}\n\nRespond with only the result. Use JSON when the result is structured data.`,
          },
        ],
      })
      const textBlock = response.content.find(b => b.type === 'text')
      const text = textBlock?.type === 'text' ? textBlock.text : ''
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}
