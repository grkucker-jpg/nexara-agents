import OpenAI from 'openai'
import 'dotenv/config'

// Read the Groq API key tolerantly. Env var names are case-sensitive on Linux,
// so a variable saved as "Groq_Api_Key" would not be found via process.env.GROQ_API_KEY.
// We scan case-insensitively so any reasonable casing works.
function getGroqKey(): string {
  if (process.env.GROQ_API_KEY) return process.env.GROQ_API_KEY
  for (const [name, value] of Object.entries(process.env)) {
    if (name.toLowerCase() === 'groq_api_key' && value) return value
  }
  return ''
}

export function createGroqClient(): OpenAI {
  return new OpenAI({
    apiKey: getGroqKey(),
    baseURL: 'https://api.groq.com/openai/v1',
  })
}
