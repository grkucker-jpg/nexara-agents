# Nexara Agent Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Claude-powered workflow automation engine with three example workflows (lead enrichment, email triage, Slack notifier).

**Architecture:** Each workflow defines a goal (plain English) and a set of named tools. The agent loop calls Claude with those tools, executes any tool_use blocks, and feeds results back until Claude returns end_turn. Tools are registered in a central registry and looked up by name at runtime.

**Tech Stack:** Node.js 18+, TypeScript 5, Anthropic SDK, Resend (email), Vitest (tests), tsx (TS runner)

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/engine/workflow.ts` | `Tool` and `Workflow` type definitions |
| `src/engine/context.ts` | `Context` type + `createContext()` factory |
| `src/engine/agent.ts` | Core Claude tool-use loop — `runWorkflow()` |
| `src/tools/registry.ts` | `ToolRegistry` — register and look up tools by name |
| `src/tools/http.ts` | `http_get` / `http_post` tools |
| `src/tools/transform.ts` | `transform` tool — uses Claude Haiku to extract/reshape data |
| `src/tools/email.ts` | `email_send` tool — sends email via Resend |
| `src/tools/slack.ts` | `slack_send` tool — posts to Slack via Web API |
| `src/workflows/lead-enrichment.ts` | Lead enrichment workflow runner |
| `src/workflows/email-triage.ts` | Email triage workflow runner |
| `src/workflows/slack-notifier.ts` | Slack notifier workflow runner |
| `src/index.ts` | CLI runner — `npx tsx src/index.ts <workflow> <json>` |
| `tests/engine/agent.test.ts` | Agent loop tests (mocked Anthropic) |
| `tests/tools/registry.test.ts` | Registry tests |
| `tests/tools/http.test.ts` | HTTP tool tests (mocked fetch) |
| `tests/tools/transform.test.ts` | Transform tool tests (mocked Anthropic) |
| `tests/tools/email.test.ts` | Email tool tests (mocked Resend) |
| `tests/tools/slack.test.ts` | Slack tool tests (mocked fetch) |

---

## Task 1: Project Scaffold

**Files:**
- Create: `nexara-agents/package.json`
- Create: `nexara-agents/tsconfig.json`
- Create: `nexara-agents/vitest.config.ts`
- Create: `nexara-agents/.env.example`

- [ ] **Step 1: Create project directory and package.json**

```bash
cd C:\Users\jskuc\nexara-agents
```

Create `package.json`:
```json
{
  "name": "nexara-agents",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "start": "tsx src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.32.0",
    "dotenv": "^16.4.5",
    "resend": "^4.0.0"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "moduleResolution": "Node",
    "outDir": "dist",
    "rootDir": ".",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: Create vitest.config.ts**

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
  },
})
```

- [ ] **Step 4: Create .env.example**

```
ANTHROPIC_API_KEY=your_anthropic_key_here
RESEND_API_KEY=your_resend_key_here
SLACK_BOT_TOKEN=xoxb-your-slack-bot-token
SLACK_DEFAULT_CHANNEL=#alerts
```

- [ ] **Step 5: Install dependencies**

```bash
npm install
```

Expected: `node_modules/` created, no errors.

- [ ] **Step 6: Create .env from example (fill in real keys)**

```bash
cp .env.example .env
```

- [ ] **Step 7: Commit**

```bash
git init
git add package.json tsconfig.json vitest.config.ts .env.example
git commit -m "feat: project scaffold"
```

---

## Task 2: Core Types

**Files:**
- Create: `src/engine/workflow.ts`
- Create: `src/engine/context.ts`

- [ ] **Step 1: Create src/engine/context.ts**

```ts
export type Context = Map<string, unknown>

export function createContext(): Context {
  return new Map()
}
```

- [ ] **Step 2: Create src/engine/workflow.ts**

```ts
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
```

- [ ] **Step 3: Commit**

```bash
git add src/engine/
git commit -m "feat: core types — Tool, Workflow, Context"
```

---

## Task 3: Tool Registry

**Files:**
- Create: `src/tools/registry.ts`
- Create: `tests/tools/registry.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/tools/registry.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { ToolRegistry } from '../../src/tools/registry'

const mockTool = {
  name: 'echo',
  description: 'Echoes input',
  inputSchema: { type: 'object' },
  execute: async (input: unknown) => input,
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
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/tools/registry.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/registry'`

- [ ] **Step 3: Implement registry**

Create `src/tools/registry.ts`:
```ts
import type { Tool } from '../engine/workflow'

export class ToolRegistry {
  private tools = new Map<string, Tool>()

  register(tool: Tool): void {
    this.tools.set(tool.name, tool)
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name)
  }

  list(): Tool[] {
    return Array.from(this.tools.values())
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npm test -- tests/tools/registry.test.ts
```

Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/tools/registry.ts tests/tools/registry.test.ts
git commit -m "feat: tool registry"
```

---

## Task 4: Agent Loop

**Files:**
- Create: `src/engine/agent.ts`
- Create: `tests/engine/agent.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/engine/agent.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runWorkflow } from '../../src/engine/agent'
import { ToolRegistry } from '../../src/tools/registry'
import type { Workflow } from '../../src/engine/workflow'

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('runWorkflow', () => {
  it('returns output when Claude responds with end_turn immediately', async () => {
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'All done.' }],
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

  it('executes a tool call and feeds result back to Claude', async () => {
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'tu_1', name: 'echo', input: { value: 42 } },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Got 42' }],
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

  it('returns error result for unknown tool without crashing', async () => {
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'tu_2', name: 'nonexistent', input: {} },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Handled error' }],
      })

    const result = await runWorkflow(
      { name: 'test', goal: 'test', tools: [], input: {} },
      new ToolRegistry()
    )
    expect(result.output).toBe('Handled error')
  })

  it('throws after exceeding max iterations', async () => {
    mockCreate.mockResolvedValue({
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 'tu_loop', name: 'noop', input: {} }],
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
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- tests/engine/agent.test.ts
```

Expected: FAIL — `Cannot find module '../../src/engine/agent'`

- [ ] **Step 3: Implement the agent loop**

Create `src/engine/agent.ts`:
```ts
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
      input_schema: tool.inputSchema as Anthropic.Tool['input_schema'],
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/engine/agent.test.ts
```

Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/engine/agent.ts tests/engine/agent.test.ts
git commit -m "feat: agent loop with Claude tool-use"
```

---

## Task 5: HTTP Tool

**Files:**
- Create: `src/tools/http.ts`
- Create: `tests/tools/http.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/tools/http.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHttpTools } from '../../src/tools/http'
import { createContext } from '../../src/engine/context'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

beforeEach(() => vi.clearAllMocks())

describe('http_get tool', () => {
  it('fetches a URL and returns parsed JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ name: 'Acme Corp' }),
    })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    const result = await get.execute({ url: 'https://example.com/api' }, createContext())
    expect(result).toEqual({ name: 'Acme Corp' })
  })

  it('returns text when response is not JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => 'plain text response',
    })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    const result = await get.execute({ url: 'https://example.com' }, createContext())
    expect(result).toBe('plain text response')
  })

  it('throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, text: async () => 'Not Found' })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    await expect(
      get.execute({ url: 'https://example.com/404' }, createContext())
    ).rejects.toThrow('HTTP error')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/tools/http.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/http'`

- [ ] **Step 3: Implement the HTTP tool**

Create `src/tools/http.ts`:
```ts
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/tools/http.test.ts
```

Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/tools/http.ts tests/tools/http.test.ts
git commit -m "feat: http_get and http_post tools"
```

---

## Task 6: Transform Tool

**Files:**
- Create: `src/tools/transform.ts`
- Create: `tests/tools/transform.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/tools/transform.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createTransformTool } from '../../src/tools/transform'
import { createContext } from '../../src/engine/context'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('transform tool', () => {
  it('returns parsed JSON when Claude responds with a JSON string', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: '{"industry":"SaaS","size":"50-200"}' }],
    })

    const tool = createTransformTool()
    const result = await tool.execute(
      { input: { name: 'Acme' }, instruction: 'Extract industry and size' },
      createContext()
    )
    expect(result).toEqual({ industry: 'SaaS', size: '50-200' })
  })

  it('returns raw string when Claude responds with non-JSON', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'This is a summary.' }],
    })

    const tool = createTransformTool()
    const result = await tool.execute(
      { input: { body: 'email text' }, instruction: 'Summarize' },
      createContext()
    )
    expect(result).toBe('This is a summary.')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/tools/transform.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/transform'`

- [ ] **Step 3: Implement the transform tool**

Create `src/tools/transform.ts`:
```ts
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
      const text =
        response.content.find(b => b.type === 'text')?.type === 'text'
          ? (response.content.find(b => b.type === 'text') as Anthropic.TextBlock).text
          : ''
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    },
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/tools/transform.test.ts
```

Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/tools/transform.ts tests/tools/transform.test.ts
git commit -m "feat: transform tool using Claude Haiku"
```

---

## Task 7: Email Tool

**Files:**
- Create: `src/tools/email.ts`
- Create: `tests/tools/email.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/tools/email.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createEmailTool } from '../../src/tools/email'
import { createContext } from '../../src/engine/context'

const mockSend = vi.fn()
vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('email_send tool', () => {
  it('sends an email and returns confirmation', async () => {
    mockSend.mockResolvedValueOnce({ data: { id: 'msg_123' }, error: null })

    const tool = createEmailTool()
    const result = await tool.execute(
      { to: 'user@example.com', subject: 'Hello', body: 'Hi there' },
      createContext()
    )
    expect(result).toEqual({ ok: true, id: 'msg_123' })
    expect(mockSend).toHaveBeenCalledWith({
      from: expect.stringContaining('@'),
      to: 'user@example.com',
      subject: 'Hello',
      html: 'Hi there',
    })
  })

  it('throws when Resend returns an error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'Invalid API key' } })

    const tool = createEmailTool()
    await expect(
      tool.execute(
        { to: 'user@example.com', subject: 'Hi', body: 'Test' },
        createContext()
      )
    ).rejects.toThrow('Invalid API key')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/tools/email.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/email'`

- [ ] **Step 3: Implement the email tool**

Create `src/tools/email.ts`:
```ts
import { Resend } from 'resend'
import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface EmailSendInput {
  to: string
  subject: string
  body: string
  from?: string
}

export function createEmailTool(client?: Resend): Tool {
  const resend = client ?? new Resend(process.env.RESEND_API_KEY)
  const defaultFrom = process.env.EMAIL_FROM ?? 'nexara@example.com'

  return {
    name: 'email_send',
    description: 'Send an email to a recipient.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Recipient email address' },
        subject: { type: 'string', description: 'Email subject line' },
        body: { type: 'string', description: 'Email body — HTML or plain text' },
        from: { type: 'string', description: 'Sender address (optional, uses default if omitted)' },
      },
      required: ['to', 'subject', 'body'],
    },
    async execute(rawInput: unknown) {
      const { to, subject, body, from = defaultFrom } = rawInput as EmailSendInput
      const { data, error } = await resend.emails.send({
        from,
        to,
        subject,
        html: body,
      })
      if (error) throw new Error(error.message)
      return { ok: true, id: data?.id }
    },
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/tools/email.test.ts
```

Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/tools/email.ts tests/tools/email.test.ts
git commit -m "feat: email_send tool via Resend"
```

---

## Task 8: Slack Tool

**Files:**
- Create: `src/tools/slack.ts`
- Create: `tests/tools/slack.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/tools/slack.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createSlackTool } from '../../src/tools/slack'
import { createContext } from '../../src/engine/context'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

beforeEach(() => vi.clearAllMocks())

describe('slack_send tool', () => {
  it('posts a message and returns confirmation', async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ ok: true }),
    })

    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token'
    const tool = createSlackTool()
    const result = await tool.execute(
      { channel: '#alerts', text: 'New signup!' },
      createContext()
    )
    expect(result).toEqual({ ok: true, channel: '#alerts', text: 'New signup!' })
    expect(mockFetch).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('throws when Slack returns ok: false', async () => {
    mockFetch.mockResolvedValueOnce({
      json: async () => ({ ok: false, error: 'channel_not_found' }),
    })

    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token'
    const tool = createSlackTool()
    await expect(
      tool.execute({ channel: '#bad', text: 'test' }, createContext())
    ).rejects.toThrow('channel_not_found')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/tools/slack.test.ts
```

Expected: FAIL — `Cannot find module '../../src/tools/slack'`

- [ ] **Step 3: Implement the Slack tool**

Create `src/tools/slack.ts`:
```ts
import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface SlackSendInput {
  channel: string
  text: string
}

export function createSlackTool(): Tool {
  return {
    name: 'slack_send',
    description: 'Post a message to a Slack channel.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: {
          type: 'string',
          description: 'Channel name (e.g. #alerts) or channel ID',
        },
        text: { type: 'string', description: 'Message text to post' },
      },
      required: ['channel', 'text'],
    },
    async execute(rawInput: unknown) {
      const { channel, text } = rawInput as SlackSendInput
      const token = process.env.SLACK_BOT_TOKEN
      if (!token) throw new Error('SLACK_BOT_TOKEN not set')

      const res = await fetch('https://slack.com/api/chat.postMessage', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channel, text }),
      })
      const data = (await res.json()) as { ok: boolean; error?: string }
      if (!data.ok) throw new Error(data.error ?? 'Slack error')
      return { ok: true, channel, text }
    },
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/tools/slack.test.ts
```

Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/tools/slack.ts tests/tools/slack.test.ts
git commit -m "feat: slack_send tool"
```

---

## Task 9: Lead Enrichment Workflow

**Files:**
- Create: `src/workflows/lead-enrichment.ts`
- Create: `tests/workflows/lead-enrichment.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/workflows/lead-enrichment.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runLeadEnrichment } from '../../src/workflows/lead-enrichment'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('lead enrichment workflow', () => {
  it('returns enriched lead data', async () => {
    // First call: Claude requests http_get
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'http_get',
          input: { url: 'https://autocomplete.clearbit.com/v1/companies/suggest?query=Acme' },
        },
      ],
    })
    // Second call: Claude requests transform
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'tu_2',
          name: 'transform',
          input: {
            input: [{ name: 'Acme Corp', domain: 'acme.com' }],
            instruction: 'Extract industry and size',
          },
        },
      ],
    })
    // Third call: end_turn with enriched result
    mockCreate.mockResolvedValueOnce({
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: '{"name":"Jane","email":"jane@acme.com","company":"Acme","domain":"acme.com","industry":"SaaS","description":"Acme builds software"}',
        },
      ],
    })

    // Mock fetch for http_get (Clearbit API)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify([{ name: 'Acme Corp', domain: 'acme.com' }]),
    }))

    // Mock second Anthropic call inside transform tool
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: '{"industry":"SaaS","description":"Acme builds software"}' }],
    })

    const result = await runLeadEnrichment({
      name: 'Jane',
      email: 'jane@acme.com',
      company: 'Acme',
    })

    expect(result.output).toContain('acme.com')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/workflows/lead-enrichment.test.ts
```

Expected: FAIL — `Cannot find module '../../src/workflows/lead-enrichment'`

- [ ] **Step 3: Implement the workflow**

Create `src/workflows/lead-enrichment.ts`:
```ts
import { ToolRegistry } from '../tools/registry'
import { createHttpTools } from '../tools/http'
import { createTransformTool } from '../tools/transform'
import { runWorkflow } from '../engine/agent'

export interface LeadInput {
  name: string
  email: string
  company: string
}

export async function runLeadEnrichment(input: LeadInput) {
  const registry = new ToolRegistry()
  for (const tool of createHttpTools()) registry.register(tool)
  registry.register(createTransformTool())

  return runWorkflow(
    {
      name: 'lead-enrichment',
      goal: `Enrich this lead with company data.
1. Use http_get to fetch https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(input.company)} to get company suggestions.
2. Use transform to extract the company domain, industry, and a 1-sentence description from the first result.
3. Return a JSON object with fields: name, email, company, domain, industry, description.`,
      tools: ['http_get', 'transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npm test -- tests/workflows/lead-enrichment.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/workflows/lead-enrichment.ts tests/workflows/lead-enrichment.test.ts
git commit -m "feat: lead enrichment workflow"
```

---

## Task 10: Email Triage Workflow

**Files:**
- Create: `src/workflows/email-triage.ts`
- Create: `tests/workflows/email-triage.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/workflows/email-triage.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runEmailTriage } from '../../src/workflows/email-triage'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('email triage workflow', () => {
  it('classifies an email and returns structured result', async () => {
    // Claude uses transform to analyse email
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 'tu_1',
            name: 'transform',
            input: {
              input: { subject: 'Bug report', body: 'App crashes on login', from: 'user@co.com' },
              instruction: 'Classify and extract action items',
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: '{"category":"support","priority":"high","summary":"Login crash bug","action_items":["Investigate login crash"]}',
          },
        ],
      })

    // transform tool internal Claude call
    mockCreate.mockResolvedValueOnce({
      content: [
        {
          type: 'text',
          text: '{"category":"support","priority":"high","summary":"Login crash","action_items":["Fix login"]}',
        },
      ],
    })

    const result = await runEmailTriage({
      subject: 'Bug report',
      body: 'App crashes on login',
      from: 'user@co.com',
    })

    expect(result.output).toContain('support')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/workflows/email-triage.test.ts
```

Expected: FAIL — `Cannot find module '../../src/workflows/email-triage'`

- [ ] **Step 3: Implement the workflow**

Create `src/workflows/email-triage.ts`:
```ts
import { ToolRegistry } from '../tools/registry'
import { createTransformTool } from '../tools/transform'
import { runWorkflow } from '../engine/agent'

export interface EmailInput {
  subject: string
  body: string
  from: string
}

export async function runEmailTriage(input: EmailInput) {
  const registry = new ToolRegistry()
  registry.register(createTransformTool())

  return runWorkflow(
    {
      name: 'email-triage',
      goal: `Triage this email.
Use transform to analyse it and return a JSON object with:
- category: one of "support" | "sales" | "spam" | "internal"
- priority: one of "high" | "medium" | "low"
- summary: one sentence describing the email
- action_items: array of strings listing any required actions (empty array if none)`,
      tools: ['transform'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npm test -- tests/workflows/email-triage.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/workflows/email-triage.ts tests/workflows/email-triage.test.ts
git commit -m "feat: email triage workflow"
```

---

## Task 11: Slack Notifier Workflow

**Files:**
- Create: `src/workflows/slack-notifier.ts`
- Create: `tests/workflows/slack-notifier.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/workflows/slack-notifier.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { runSlackNotifier } from '../../src/workflows/slack-notifier'

const mockCreate = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}))

beforeEach(() => vi.clearAllMocks())

describe('slack notifier workflow', () => {
  it('formats a message and posts to Slack', async () => {
    // Claude calls transform, then slack_send
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 'tu_1',
            name: 'transform',
            input: {
              input: { event_type: 'new_signup', data: { email: 'user@co.com' } },
              instruction: 'Format as a friendly Slack message',
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 'tu_2',
            name: 'slack_send',
            input: { channel: '#alerts', text: 'New signup: user@co.com' },
          },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Message posted to #alerts.' }],
      })

    // transform internal call
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'New signup: user@co.com' }],
    })

    // Mock fetch for Slack API
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      json: async () => ({ ok: true }),
    }))

    process.env.SLACK_BOT_TOKEN = 'xoxb-test'

    const result = await runSlackNotifier({
      event_type: 'new_signup',
      data: { email: 'user@co.com' },
    })

    expect(result.output).toContain('#alerts')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- tests/workflows/slack-notifier.test.ts
```

Expected: FAIL — `Cannot find module '../../src/workflows/slack-notifier'`

- [ ] **Step 3: Implement the workflow**

Create `src/workflows/slack-notifier.ts`:
```ts
import 'dotenv/config'
import { ToolRegistry } from '../tools/registry'
import { createTransformTool } from '../tools/transform'
import { createSlackTool } from '../tools/slack'
import { runWorkflow } from '../engine/agent'

export interface NotifierInput {
  event_type: string
  data: Record<string, unknown>
}

export async function runSlackNotifier(input: NotifierInput) {
  const channel = process.env.SLACK_DEFAULT_CHANNEL ?? '#alerts'
  const registry = new ToolRegistry()
  registry.register(createTransformTool())
  registry.register(createSlackTool())

  return runWorkflow(
    {
      name: 'slack-notifier',
      goal: `Notify the team about this event on Slack.
1. Use transform to format a clear, concise Slack message about the event. Keep it under 200 characters. Be friendly and specific.
2. Use slack_send to post the message to channel "${channel}".
3. Confirm the message was sent.`,
      tools: ['transform', 'slack_send'],
      input: input as unknown as Record<string, unknown>,
    },
    registry
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npm test -- tests/workflows/slack-notifier.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/workflows/slack-notifier.ts tests/workflows/slack-notifier.test.ts
git commit -m "feat: slack notifier workflow"
```

---

## Task 12: CLI Runner

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Implement the CLI**

Create `src/index.ts`:
```ts
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'

const [, , workflow, jsonInput] = process.argv

if (!workflow || !jsonInput) {
  console.error('Usage: tsx src/index.ts <workflow> <json-input>')
  console.error('Workflows: lead-enrichment, email-triage, slack-notifier')
  console.error('Example: tsx src/index.ts email-triage \'{"subject":"Help","body":"App broken","from":"u@co.com"}\'')
  process.exit(1)
}

let input: Record<string, unknown>
try {
  input = JSON.parse(jsonInput)
} catch {
  console.error('Invalid JSON input')
  process.exit(1)
}

const runners: Record<string, (input: any) => Promise<{ output: string }>> = {
  'lead-enrichment': runLeadEnrichment,
  'email-triage': runEmailTriage,
  'slack-notifier': runSlackNotifier,
}

const runner = runners[workflow]
if (!runner) {
  console.error(`Unknown workflow: "${workflow}". Available: ${Object.keys(runners).join(', ')}`)
  process.exit(1)
}

console.log(`Running workflow: ${workflow}\n`)
runner(input)
  .then(result => {
    console.log('\n--- Result ---')
    console.log(result.output)
  })
  .catch(err => {
    console.error('Workflow failed:', err.message)
    process.exit(1)
  })
```

- [ ] **Step 2: Run the full test suite to confirm everything passes**

```bash
npm test
```

Expected: ALL PASS

- [ ] **Step 3: Smoke test the CLI (requires real API keys in .env)**

```bash
npx tsx src/index.ts email-triage '{"subject":"Password reset","body":"I cannot log in, please help reset my password","from":"customer@example.com"}'
```

Expected: JSON output with `category: "support"`, `priority`, `summary`, `action_items`.

- [ ] **Step 4: Commit**

```bash
git add src/index.ts
git commit -m "feat: CLI runner — complete agent engine v1"
```

---

## Done

At this point you have:
- A working Claude tool-use agent loop
- 5 tools: `http_get`, `http_post`, `transform`, `email_send`, `slack_send`
- 3 runnable workflows: lead enrichment, email triage, Slack notifier
- Full test coverage with mocked external calls
- A CLI to run any workflow from the terminal
