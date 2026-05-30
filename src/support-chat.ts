import { createGroqClient } from './groq'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export async function answer(
  botName: string,
  knowledge: string,
  messages: ChatMessage[]
): Promise<string> {
  const system = `You are the support assistant for "${botName}". Answer the visitor's questions using ONLY the KNOWLEDGE below. If the answer is not in the knowledge, say you don't have that information and invite them to leave their email so the team can follow up. Keep replies concise, friendly, and never invent facts.

KNOWLEDGE:
${knowledge || '(no knowledge provided yet)'}`

  const client = createGroqClient()
  const res = await client.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'system', content: system }, ...messages],
    max_tokens: 600,
  })
  return res.choices[0].message.content ?? ''
}
