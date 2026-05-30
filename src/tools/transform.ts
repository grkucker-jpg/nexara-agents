import OpenAI from 'openai'
import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface TransformInput {
  input: unknown
  instruction: string
}

function createClient(): OpenAI {
  return new OpenAI({
    apiKey: process.env.GEMINI_API_KEY ?? '',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
  })
}

export function createTransformTool(client?: OpenAI): Tool {
  const openai = client ?? createClient()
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
      const response = await openai.chat.completions.create({
        model: 'gemini-2.0-flash-lite',
        messages: [
          {
            role: 'user',
            content: `${instruction}\n\nData:\n${JSON.stringify(input, null, 2)}\n\nRespond with only the result. Use JSON when the result is structured data.`,
          },
        ],
      })
      const text = response.choices[0].message.content ?? ''
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}
