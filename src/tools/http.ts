import type { Tool } from '../engine/workflow'

interface HttpGetInput {
  url: string
  headers?: Record<string, string>
}

interface HttpPostInput {
  url: string
  body: unknown
  headers?: Record<string, string>
}

async function fetchAndParse(url: string, options?: RequestInit): Promise<unknown> {
  const res = await fetch(url, options)
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`HTTP error ${res.status}: ${text}`)
  }
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export function createHttpTools(): Tool[] {
  return [
    {
      name: 'http_get',
      description: 'Make an HTTP GET request to a URL and return the response body.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The URL to fetch' },
          headers: { type: 'object', description: 'Optional request headers' },
        },
        required: ['url'],
      },
      async execute(input: unknown) {
        const { url, headers } = input as HttpGetInput
        return fetchAndParse(url, { headers })
      },
    },
    {
      name: 'http_post',
      description: 'Make an HTTP POST request with a JSON body and return the response.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The URL to post to' },
          body: { description: 'The JSON body to send' },
          headers: { type: 'object', description: 'Optional request headers' },
        },
        required: ['url', 'body'],
      },
      async execute(input: unknown) {
        const { url, body, headers } = input as HttpPostInput
        return fetchAndParse(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(body),
        })
      },
    },
  ]
}
