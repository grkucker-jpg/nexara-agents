# Nexara Agent Engine — Design Spec
**Date:** 2026-05-29  
**Status:** Approved

## Overview

A Claude-powered workflow automation engine. Users define workflows as a goal (plain English) + a set of tools. Claude decides which tools to call and in what order, looping until the task is complete. Built with Node.js + TypeScript, powered by Claude claude-sonnet-4-6 via the Anthropic SDK.

## Architecture

### Project Structure

```
nexara-agents/
├── src/
│   ├── engine/
│   │   ├── agent.ts        # Core Claude tool-use loop
│   │   ├── workflow.ts     # Workflow + Tool type definitions
│   │   └── context.ts      # Shared state passed between tool calls
│   ├── tools/
│   │   ├── registry.ts     # Register and look up tools by name
│   │   ├── http.ts         # HTTP GET/POST requests
│   │   ├── email.ts        # Send email via Resend
│   │   ├── slack.ts        # Post message to Slack
│   │   └── transform.ts    # Extract / reshape data with Claude
│   ├── workflows/
│   │   ├── lead-enrichment.ts
│   │   ├── email-triage.ts
│   │   └── slack-notifier.ts
│   └── index.ts            # CLI runner
├── .env.example
├── tsconfig.json
└── package.json
```

## Core Types

```ts
interface Tool {
  name: string
  description: string
  inputSchema: object   // JSON Schema used by Claude to call the tool
  execute: (input: unknown, ctx: Context) => Promise<unknown>
}

interface Workflow {
  name: string
  goal: string          // Plain English goal — becomes Claude's system prompt
  tools: string[]       // Tool names Claude is allowed to use
  input: Record<string, unknown>
}

type Context = Map<string, unknown>  // Shared state readable/writable by tools
```

## Agent Loop (`agent.ts`)

```
runWorkflow(workflow, toolRegistry):
  1. Build messages: [{ role: "user", content: goal + JSON.stringify(input) }]
  2. Call Claude (claude-sonnet-4-6) with the workflow's allowed tools
  3. If response contains tool_use blocks:
       → execute each tool with (input, ctx)
       → append tool_result blocks to messages
       → go to step 2
  4. If stop_reason === "end_turn":
       → return { output: final text, context: ctx }
```

- Max iterations: 10 (prevents runaway loops)
- Each tool call logged: name + input + output
- Tool errors caught and returned as tool_result with `is_error: true`

## Tool Registry (`registry.ts`)

A `Map<string, Tool>`. Tools registered at startup. Agent looks up tool by name on each tool_use block. Unknown tool names return an error result without crashing the loop.

## Tools

| Tool | Description | Key inputs |
|------|-------------|------------|
| `http_get` | Fetch a URL, return response body | `url`, optional `headers` |
| `http_post` | POST JSON to a URL | `url`, `body`, optional `headers` |
| `email_send` | Send email via Resend | `to`, `subject`, `body` |
| `slack_send` | Post message to Slack channel | `channel`, `text` |
| `transform` | Ask Claude to extract/reshape data | `input`, `instruction` |

## Example Workflows

### 1. Lead Enrichment
- **Input:** `{ name, email, company }`
- **Goal:** Fetch company info via http_get, extract industry/size/summary with transform, return enriched lead object
- **Tools:** `http_get`, `transform`
- **Output:** `{ name, email, company, industry, size, summary }`

### 2. Email Triage
- **Input:** `{ subject, body, from }`
- **Goal:** Classify email (support/sales/spam/internal), extract action items, assign priority
- **Tools:** `transform`
- **Output:** `{ category, priority, summary, action_items[] }`

### 3. Slack Notifier
- **Input:** `{ event_type, data }`
- **Goal:** Format a clear Slack message about the event and post to #alerts
- **Tools:** `transform`, `slack_send`
- **Output:** Slack confirmation + formatted message text

## Out of Scope (v1)

- REST API / HTTP server
- Auth / API keys per user
- Database persistence / run history
- Dashboard UI
- Scheduled/recurring workflows

## Environment Variables

```
ANTHROPIC_API_KEY=
RESEND_API_KEY=
SLACK_BOT_TOKEN=
SLACK_DEFAULT_CHANNEL=#alerts
```
