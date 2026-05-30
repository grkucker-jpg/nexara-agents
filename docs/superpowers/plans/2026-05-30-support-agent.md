# Nexara Support Agent (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an embeddable AI customer-support chat widget — owners paste their knowledge in a dashboard, drop a script tag on their site, and visitors get 24/7 answers with email capture when the bot can't help.

**Architecture:** Two new Supabase tables (`bots`, `leads`). Backend modules for bot config, leads, and a single-call Groq chat. An owner dashboard page, a public embeddable `widget.js`, and public CORS-enabled `/api/chat` + `/api/lead` endpoints. Built on the existing Express + Supabase + Groq foundation.

**Tech Stack:** Node + TypeScript, Express, Supabase (Postgres + service-role client), Groq via OpenAI SDK, Vitest, vanilla JS widget.

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/bots.ts` | `getBotByUser`, `upsertBot`, `getBotById` |
| `src/leads.ts` | `saveLead`, `getLeadsByUser` |
| `src/support-chat.ts` | `answer(botName, knowledge, messages)` — one Groq call |
| `src/server.ts` | wire bot/leads/chat/lead endpoints + CORS + serve dashboard (modify) |
| `public/dashboard.html` | owner control panel (bot editor, embed snippet, leads) |
| `public/widget.js` | embeddable chat widget |
| `tests/bots.test.ts` | unit tests for bots module |
| `tests/leads.test.ts` | unit tests for leads module |
| `tests/support-chat.test.ts` | unit test for support-chat |

---

## Task 1: Create Supabase tables (MANUAL — user does this)

- [ ] **Step 1: Run the table SQL**

In the Supabase dashboard → **SQL Editor** → **New query** → paste and **Run**:

```sql
create table public.bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'Support Bot',
  knowledge text not null default '',
  created_at timestamptz not null default now()
);
alter table public.bots enable row level security;

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots(id) on delete cascade,
  email text not null,
  message text not null default '',
  created_at timestamptz not null default now()
);
alter table public.leads enable row level security;
create index leads_bot_id_created_at_idx on public.leads (bot_id, created_at desc);
```

Expected: "Success. No rows returned." No new env vars or keys needed — reuses existing Supabase + Groq config.

When done, signal the controller to proceed to Task 2.

---

## Task 2: Bots Module

**Files:**
- Create: `src/bots.ts`
- Create: `tests/bots.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/bots.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockUpsert = vi.fn()
const mockSelectEqSingle = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      upsert: mockUpsert,
      select: mockSelect,
    }),
  }),
}))

import { getBotByUser, upsertBot, getBotById } from '../src/bots'

beforeEach(() => {
  vi.clearAllMocks()
  mockSelectEqSingle.mockResolvedValue({ data: { id: 'bot-1', name: 'Acme', knowledge: 'K' }, error: null })
  mockEq.mockReturnValue({ single: mockSelectEqSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'bot-1' }, error: null }) }) })
})

describe('getBotByUser', () => {
  it('selects the bot scoped to the user id', async () => {
    const bot = await getBotByUser('user-1')
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-1')
    expect(bot).toEqual({ id: 'bot-1', name: 'Acme', knowledge: 'K' })
  })

  it('returns null when no bot exists', async () => {
    mockSelectEqSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    const bot = await getBotByUser('user-1')
    expect(bot).toBeNull()
  })
})

describe('getBotById', () => {
  it('selects a bot by its public id', async () => {
    const bot = await getBotById('bot-1')
    expect(mockEq).toHaveBeenCalledWith('id', 'bot-1')
    expect(bot).toEqual({ id: 'bot-1', name: 'Acme', knowledge: 'K' })
  })
})

describe('upsertBot', () => {
  it('upserts the bot row on user_id conflict', async () => {
    await upsertBot('user-1', 'Acme', 'some knowledge')
    expect(mockUpsert).toHaveBeenCalledWith(
      { user_id: 'user-1', name: 'Acme', knowledge: 'some knowledge' },
      { onConflict: 'user_id' }
    )
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
cd C:\Users\jskuc\nexara-agents
npm test -- tests/bots.test.ts
```
Expected: FAIL — `Cannot find module '../src/bots'`

- [ ] **Step 3: Implement**

Create `src/bots.ts`:
```ts
import { getSupabaseAdmin } from './supabase'

export interface Bot {
  id: string
  name: string
  knowledge: string
}

export async function getBotByUser(userId: string): Promise<Bot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select('id, name, knowledge')
    .eq('user_id', userId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null // no row
    throw new Error(error.message)
  }
  return data as Bot
}

export async function getBotById(botId: string): Promise<Bot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select('id, name, knowledge')
    .eq('id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as Bot
}

export async function upsertBot(userId: string, name: string, knowledge: string): Promise<Bot> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .upsert({ user_id: userId, name, knowledge }, { onConflict: 'user_id' })
    .select('id, name, knowledge')
    .single()
  if (error) throw new Error(error.message)
  return data as Bot
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/bots.test.ts
```
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/bots.ts tests/bots.test.ts
git commit -m "feat: bots module — get/upsert bot config"
```

---

## Task 3: Leads Module

**Files:**
- Create: `src/leads.ts`
- Create: `tests/leads.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/leads.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockOrder = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => ({
      insert: mockInsert,
      select: mockSelect,
      _table: table,
    }),
  }),
}))

import { saveLead, getLeadsByUser } from '../src/leads'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockResolvedValue({ error: null })
  mockOrder.mockResolvedValue({ data: [{ id: 'l1', email: 'a@b.com' }], error: null })
  mockEq.mockReturnValue({ order: mockOrder })
  mockSelect.mockReturnValue({ eq: mockEq })
})

describe('saveLead', () => {
  it('inserts a lead with bot_id, email, message', async () => {
    await saveLead('bot-1', 'visitor@x.com', 'pricing question')
    expect(mockInsert).toHaveBeenCalledWith({
      bot_id: 'bot-1',
      email: 'visitor@x.com',
      message: 'pricing question',
    })
  })

  it('throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'insert failed' } })
    await expect(saveLead('bot-1', 'v@x.com', '')).rejects.toThrow('insert failed')
  })
})

describe('getLeadsByUser', () => {
  it('returns leads joined through the user bot, newest first', async () => {
    const leads = await getLeadsByUser('user-1')
    expect(mockSelect).toHaveBeenCalled()
    expect(mockEq).toHaveBeenCalledWith('bots.user_id', 'user-1')
    expect(mockOrder).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(leads).toEqual([{ id: 'l1', email: 'a@b.com' }])
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
npm test -- tests/leads.test.ts
```
Expected: FAIL — `Cannot find module '../src/leads'`

- [ ] **Step 3: Implement**

Create `src/leads.ts`:
```ts
import { getSupabaseAdmin } from './supabase'

export interface Lead {
  id: string
  email: string
  message: string
  created_at: string
}

export async function saveLead(botId: string, email: string, message: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('leads')
    .insert({ bot_id: botId, email, message })
  if (error) throw new Error(error.message)
}

export async function getLeadsByUser(userId: string): Promise<Lead[]> {
  // Join leads -> bots and filter by the bot owner. Supabase embeds the related
  // table with `bots!inner(...)`, and we filter on the embedded column.
  const { data, error } = await getSupabaseAdmin()
    .from('leads')
    .select('id, email, message, created_at, bots!inner(user_id)')
    .eq('bots.user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Lead[]
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/leads.test.ts
```
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/leads.ts tests/leads.test.ts
git commit -m "feat: leads module — save and list captured leads"
```

---

## Task 4: Support Chat Module

**Files:**
- Create: `src/support-chat.ts`
- Create: `tests/support-chat.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/support-chat.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreate = vi.fn()
vi.mock('../src/groq', () => ({
  createGroqClient: () => ({ chat: { completions: { create: mockCreate } } }),
}))

import { answer } from '../src/support-chat'

beforeEach(() => vi.clearAllMocks())

describe('answer', () => {
  it('includes the knowledge in the system prompt and returns the reply', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: 'We are open 9-5.' } }] })

    const reply = await answer('Acme', 'Hours: 9-5 Mon-Fri.', [
      { role: 'user', content: 'What are your hours?' },
    ])

    expect(reply).toBe('We are open 9-5.')
    const callArg = mockCreate.mock.calls[0][0]
    const systemMsg = callArg.messages.find((m: any) => m.role === 'system')
    expect(systemMsg.content).toContain('Hours: 9-5 Mon-Fri.')
    expect(systemMsg.content).toContain('Acme')
  })

  it('returns empty string when the model returns no content', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: null } }] })
    const reply = await answer('Acme', 'K', [{ role: 'user', content: 'hi' }])
    expect(reply).toBe('')
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
npm test -- tests/support-chat.test.ts
```
Expected: FAIL — `Cannot find module '../src/support-chat'`

- [ ] **Step 3: Implement**

Create `src/support-chat.ts`:
```ts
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
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/support-chat.test.ts
```
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/support-chat.ts tests/support-chat.test.ts
git commit -m "feat: support-chat module — answer from knowledge via Groq"
```

---

## Task 5: Wire Server Endpoints

**Files:**
- Modify: `src/server.ts`

- [ ] **Step 1: Add imports**

In `src/server.ts`, find the import block at the top (after `import { saveRun, getRuns } from './runs'`) and add:
```ts
import { getBotByUser, upsertBot, getBotById } from './bots'
import { saveLead, getLeadsByUser } from './leads'
import { answer, ChatMessage } from './support-chat'
```

- [ ] **Step 2: Add the dashboard page route**

In `src/server.ts`, find the existing page routes block:
```ts
app.get('/history', (_req, res) => res.sendFile(path.join(__dirname, '../public/history.html')))
```
Add immediately after it:
```ts
app.get('/dashboard', (_req, res) => res.sendFile(path.join(__dirname, '../public/dashboard.html')))
app.get('/widget.js', (_req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.type('application/javascript')
  res.sendFile(path.join(__dirname, '../public/widget.js'))
})
```

- [ ] **Step 3: Add owner (auth'd) bot + leads endpoints**

In `src/server.ts`, find the `app.get('/api/history', ...)` handler block and add AFTER its closing `})`:
```ts
// Owner: read their bot config
app.get('/api/bot', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    res.json({ bot })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: save (create/update) their bot config
app.put('/api/bot', requireAuth, async (req: AuthedRequest, res) => {
  const { name, knowledge } = req.body ?? {}
  if (typeof name !== 'string' || typeof knowledge !== 'string') {
    return res.status(400).json({ error: 'name and knowledge are required' })
  }
  try {
    const bot = await upsertBot(req.userId!, name.trim() || 'Support Bot', knowledge)
    res.json({ bot })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: list captured leads
app.get('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const leads = await getLeadsByUser(req.userId!)
    res.json({ leads })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})
```

- [ ] **Step 4: Add public (CORS) chat + lead endpoints**

In `src/server.ts`, add AFTER the `/api/leads` handler from Step 3:
```ts
// Public CORS preflight + helper for widget-facing endpoints
function allowCors(res: import('express').Response) {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Headers', 'Content-Type')
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
}
app.options('/api/chat', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/lead', (_req, res) => { allowCors(res); res.sendStatus(204) })

// Public: a site visitor asks the bot a question
app.post('/api/chat', async (req, res) => {
  allowCors(res)
  const { botId, messages } = req.body ?? {}
  if (!botId || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'botId and messages are required' })
  }
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const reply = await answer(bot.name, bot.knowledge, messages as ChatMessage[])
    res.json({ reply })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: capture a visitor's email
app.post('/api/lead', async (req, res) => {
  allowCors(res)
  const { botId, email, message } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (!botId || !emailOk) {
    return res.status(400).json({ error: 'botId and a valid email are required' })
  }
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    await saveLead(botId, email, typeof message === 'string' ? message : '')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})
```

- [ ] **Step 5: Verify compile + full suite**

```bash
npx tsc --noEmit
npm test
```
Expected: tsc clean; all tests pass (27 existing + 4 bots + 3 leads + 2 support-chat = 36).

- [ ] **Step 6: Commit**

```bash
git add src/server.ts
git commit -m "feat: bot/leads/chat/lead endpoints with CORS"
```

---

## Task 6: Owner Dashboard Page

**Files:**
- Create: `public/dashboard.html`

- [ ] **Step 1: Create the dashboard**

Create `public/dashboard.html`:
```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Nexara — Support Bot</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet"/>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Inter',sans-serif;background:#060612;color:#E2E8F0;min-height:100vh}
    .blob{position:fixed;border-radius:50%;filter:blur(120px);opacity:.1;pointer-events:none}
    .blob-1{width:600px;height:600px;background:#7C3AED;top:-200px;left:-150px}
    nav{position:fixed;top:0;left:0;right:0;z-index:50;background:rgba(6,6,18,.85);backdrop-filter:blur(20px);border-bottom:1px solid rgba(255,255,255,.06);padding:0 24px;height:60px;display:flex;align-items:center;gap:10px}
    .logo-icon{width:32px;height:32px;border-radius:8px;background:linear-gradient(135deg,#7C3AED,#4F46E5);display:flex;align-items:center;justify-content:center}
    .logo-text{font-size:18px;font-weight:800;color:#fff}
    .navlink{color:#94A3B8;font-size:13px;text-decoration:none}
    #logout{margin-left:auto;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:#CBD5E1;font-size:13px;padding:6px 14px;border-radius:8px;cursor:pointer}
    main{max-width:820px;margin:0 auto;padding:90px 24px 60px}
    h1{font-size:30px;font-weight:900;margin-bottom:6px;letter-spacing:-1px}
    .sub{color:#64748B;margin-bottom:28px;font-size:14px}
    .card{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:24px;margin-bottom:20px}
    .card h2{font-size:16px;font-weight:700;margin-bottom:14px}
    label{display:block;font-size:12px;font-weight:600;color:#94A3B8;margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px}
    input,textarea{width:100%;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:11px 14px;color:#E2E8F0;font-family:inherit;font-size:14px;outline:none;margin-bottom:16px}
    input:focus,textarea:focus{border-color:rgba(167,139,250,.5)}
    textarea{resize:vertical;min-height:160px;line-height:1.5}
    .btn{background:linear-gradient(135deg,#7C3AED,#4F46E5);box-shadow:0 0 24px rgba(124,58,237,.35);border:none;border-radius:10px;color:#fff;font-size:14px;font-weight:700;padding:11px 22px;cursor:pointer}
    .btn:disabled{opacity:.6;cursor:not-allowed}
    .status{font-size:13px;margin-left:12px;color:#34D399}
    .snippet{background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:14px;font-family:'JetBrains Mono',monospace;font-size:12px;color:#CBD5E1;word-break:break-all;line-height:1.6}
    .copy-btn{margin-top:10px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#CBD5E1;font-size:12px;padding:6px 12px;border-radius:8px;cursor:pointer}
    .lead{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:13px}
    .lead .email{color:#A78BFA;font-weight:600}
    .lead .msg{color:#94A3B8;flex:1}
    .lead .ts{color:#64748B;font-size:12px;white-space:nowrap}
    .empty{color:#64748B;font-size:13px;padding:8px 0}
    .muted{color:#475569;font-size:12px;margin-top:6px}
  </style>
</head>
<body>
  <div class="blob blob-1"></div>
  <nav>
    <a href="/" style="display:flex;align-items:center;gap:10px;text-decoration:none">
      <div class="logo-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
      <span class="logo-text">Nexara</span>
    </a>
    <a href="/app" class="navlink" style="margin-left:20px">Agents</a>
    <button id="logout">Log out</button>
  </nav>
  <main>
    <h1>Your Support Bot</h1>
    <p class="sub">Paste your knowledge, copy the snippet onto your site, and the bot answers your visitors 24/7.</p>

    <div class="card">
      <h2>1. Configure</h2>
      <label>Bot name (shown to visitors)</label>
      <input id="bot-name" placeholder="Acme Support"/>
      <label>Knowledge — paste your FAQ, policies, product info, anything the bot should know</label>
      <textarea id="bot-knowledge" placeholder="Q: What are your hours?&#10;A: We're open 9-5 Mon-Fri.&#10;&#10;Shipping: Free over $50..."></textarea>
      <button class="btn" id="save-btn">Save bot</button>
      <span class="status" id="save-status"></span>
    </div>

    <div class="card">
      <h2>2. Install on your website</h2>
      <p class="muted" style="margin-bottom:10px">Paste this one line right before the &lt;/body&gt; tag of your site:</p>
      <div class="snippet" id="snippet">Save your bot first to get your snippet.</div>
      <button class="copy-btn" id="copy-btn">Copy snippet</button>
    </div>

    <div class="card">
      <h2>3. Captured leads</h2>
      <div id="leads"><div class="empty">No leads yet.</div></div>
    </div>
  </main>

  <script>
    let token = null
    let botId = null

    async function init() {
      const cfg = await fetch('/api/config').then(r => r.json())
      const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
      const { data } = await sb.auth.getSession()
      if (!data.session) { window.location.href = '/login'; return }
      token = data.session.access_token
      document.getElementById('logout').addEventListener('click', async () => {
        await sb.auth.signOut(); window.location.href = '/login'
      })
      await loadBot()
      await loadLeads()
    }

    async function loadBot() {
      const res = await fetch('/api/bot', { headers: { 'Authorization': 'Bearer ' + token } })
      if (res.status === 401) { window.location.href = '/login'; return }
      const { bot } = await res.json()
      if (bot) {
        botId = bot.id
        document.getElementById('bot-name').value = bot.name
        document.getElementById('bot-knowledge').value = bot.knowledge
        renderSnippet()
      }
    }

    function renderSnippet() {
      if (!botId) return
      const url = window.location.origin + '/widget.js'
      document.getElementById('snippet').textContent =
        '<script src="' + url + '" data-bot-id="' + botId + '"><\/script>'
    }

    document.getElementById('save-btn').addEventListener('click', async () => {
      const btn = document.getElementById('save-btn')
      const status = document.getElementById('save-status')
      btn.disabled = true; status.style.color = '#64748B'; status.textContent = 'Saving...'
      try {
        const res = await fetch('/api/bot', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({
            name: document.getElementById('bot-name').value,
            knowledge: document.getElementById('bot-knowledge').value,
          }),
        })
        const data = await res.json()
        if (res.ok) {
          botId = data.bot.id
          renderSnippet()
          status.style.color = '#34D399'; status.textContent = 'Saved ✓'
        } else {
          status.style.color = '#F87171'; status.textContent = data.error || 'Failed'
        }
      } catch {
        status.style.color = '#F87171'; status.textContent = 'Network error'
      } finally {
        btn.disabled = false
      }
    })

    document.getElementById('copy-btn').addEventListener('click', () => {
      const text = document.getElementById('snippet').textContent
      navigator.clipboard.writeText(text)
      document.getElementById('copy-btn').textContent = 'Copied!'
      setTimeout(() => document.getElementById('copy-btn').textContent = 'Copy snippet', 1500)
    })

    async function loadLeads() {
      const res = await fetch('/api/leads', { headers: { 'Authorization': 'Bearer ' + token } })
      if (!res.ok) return
      const { leads } = await res.json()
      const el = document.getElementById('leads')
      if (!leads || leads.length === 0) { el.innerHTML = '<div class="empty">No leads yet.</div>'; return }
      el.innerHTML = leads.map(l => `
        <div class="lead">
          <span class="email">${esc(l.email)}</span>
          <span class="msg">${esc(l.message || '')}</span>
          <span class="ts">${new Date(l.created_at).toLocaleDateString()}</span>
        </div>`).join('')
    }

    function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}

    init()
  </script>
</body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add public/dashboard.html
git commit -m "feat: support bot owner dashboard"
```

---

## Task 7: Embeddable Widget

**Files:**
- Create: `public/widget.js`

- [ ] **Step 1: Create the widget**

Create `public/widget.js`:
```js
(function () {
  var script = document.currentScript
  var botId = script && script.getAttribute('data-bot-id')
  if (!botId) { console.error('[Nexara] widget missing data-bot-id'); return }
  var ORIGIN = new URL(script.src).origin
  var messages = [] // {role, content}
  var lastUserMsg = ''

  // ---- styles (scoped under #nx-root) ----
  var css = ''
    + '#nx-bubble{position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;background:linear-gradient(135deg,#7C3AED,#4F46E5);box-shadow:0 6px 24px rgba(124,58,237,.5);cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2147483000}'
    + '#nx-panel{position:fixed;bottom:88px;right:20px;width:360px;max-width:calc(100vw - 40px);height:520px;max-height:calc(100vh - 120px);background:#0b0b18;border:1px solid rgba(255,255,255,.1);border-radius:16px;box-shadow:0 12px 48px rgba(0,0,0,.5);display:none;flex-direction:column;overflow:hidden;z-index:2147483000;font-family:Inter,system-ui,sans-serif}'
    + '#nx-panel.nx-open{display:flex}'
    + '#nx-head{padding:16px;background:linear-gradient(135deg,#7C3AED,#4F46E5);color:#fff;font-weight:700;font-size:15px}'
    + '#nx-msgs{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:#0b0b18}'
    + '.nx-msg{max-width:80%;padding:10px 13px;border-radius:12px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}'
    + '.nx-bot{align-self:flex-start;background:rgba(255,255,255,.07);color:#E2E8F0}'
    + '.nx-user{align-self:flex-end;background:linear-gradient(135deg,#7C3AED,#4F46E5);color:#fff}'
    + '#nx-foot{border-top:1px solid rgba(255,255,255,.08);padding:10px;background:#0b0b18}'
    + '#nx-row{display:flex;gap:8px}'
    + '#nx-input{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px 12px;color:#E2E8F0;font-size:14px;outline:none;font-family:inherit}'
    + '#nx-send{background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;padding:0 16px;cursor:pointer;font-size:14px}'
    + '#nx-email-link{display:block;text-align:center;color:#A78BFA;font-size:12px;margin-top:8px;cursor:pointer;text-decoration:underline}'
    + '#nx-email-box{display:none;margin-top:8px;gap:8px}'
    + '#nx-email-box.nx-show{display:flex}'
    + '#nx-email{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:9px 12px;color:#E2E8F0;font-size:13px;outline:none;font-family:inherit}'
  var style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)

  // ---- DOM ----
  var bubble = document.createElement('div')
  bubble.id = 'nx-bubble'
  bubble.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>'

  var panel = document.createElement('div')
  panel.id = 'nx-panel'
  panel.innerHTML = ''
    + '<div id="nx-head">Chat with us</div>'
    + '<div id="nx-msgs"></div>'
    + '<div id="nx-foot">'
    + '  <div id="nx-row"><input id="nx-input" placeholder="Type your question..." /><button id="nx-send">Send</button></div>'
    + '  <span id="nx-email-link">✉ Leave your email for a human</span>'
    + '  <div id="nx-email-box"><input id="nx-email" type="email" placeholder="you@email.com" /><button id="nx-email-send" style="padding:0 14px;background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer">OK</button></div>'
    + '</div>'

  document.body.appendChild(bubble)
  document.body.appendChild(panel)

  var msgsEl = panel.querySelector('#nx-msgs')
  var inputEl = panel.querySelector('#nx-input')
  var sendEl = panel.querySelector('#nx-send')
  var emailLink = panel.querySelector('#nx-email-link')
  var emailBox = panel.querySelector('#nx-email-box')
  var emailEl = panel.querySelector('#nx-email')

  function addMsg(role, text) {
    var d = document.createElement('div')
    d.className = 'nx-msg ' + (role === 'user' ? 'nx-user' : 'nx-bot')
    d.textContent = text
    msgsEl.appendChild(d)
    msgsEl.scrollTop = msgsEl.scrollHeight
  }

  var greeted = false
  bubble.addEventListener('click', function () {
    panel.classList.toggle('nx-open')
    if (!greeted) { greeted = true; addMsg('bot', 'Hi! How can I help you today?') }
  })

  function send() {
    var text = inputEl.value.trim()
    if (!text) return
    inputEl.value = ''
    lastUserMsg = text
    addMsg('user', text)
    messages.push({ role: 'user', content: text })
    var typing = document.createElement('div')
    typing.className = 'nx-msg nx-bot'; typing.textContent = '…'
    msgsEl.appendChild(typing); msgsEl.scrollTop = msgsEl.scrollHeight

    fetch(ORIGIN + '/api/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: botId, messages: messages }),
    }).then(function (r) { return r.json() }).then(function (data) {
      typing.remove()
      var reply = data.reply || (data.error ? 'Sorry, something went wrong.' : 'Sorry, I had trouble answering.')
      addMsg('bot', reply)
      messages.push({ role: 'assistant', content: reply })
    }).catch(function () {
      typing.remove(); addMsg('bot', 'Something went wrong, please try again.')
    })
  }

  sendEl.addEventListener('click', send)
  inputEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') send() })

  emailLink.addEventListener('click', function () { emailBox.classList.toggle('nx-show') })
  emailBox.querySelector('button').addEventListener('click', function () {
    var email = emailEl.value.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { emailEl.style.borderColor = '#F87171'; return }
    fetch(ORIGIN + '/api/lead', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId: botId, email: email, message: lastUserMsg }),
    }).then(function () {
      emailBox.classList.remove('nx-show')
      addMsg('bot', "Thanks! We'll be in touch at " + email + '.')
    }).catch(function () { addMsg('bot', 'Could not save your email, please try again.') })
  })
})();
```

- [ ] **Step 2: Commit**

```bash
git add public/widget.js
git commit -m "feat: embeddable support chat widget"
```

---

## Task 8: End-to-End Verification

**Files:** none (verification only)

- [ ] **Step 1: Full test suite**

```bash
npm test
```
Expected: 36 tests pass.

- [ ] **Step 2: Local manual test**

```bash
npm run dev
```
Then in a browser:
1. Log in, go to `http://localhost:3000/dashboard`
2. Enter a bot name + paste knowledge like "We are open 9am-5pm Monday to Friday. Returns accepted within 30 days." → Save bot
3. Confirm the embed snippet appears with a bot id
4. Create a test page `C:\Users\jskuc\nexara-agents\public\widget-test.html` containing only the snippet shown (with your real bot id), open `http://localhost:3000/widget-test.html`
5. Click the chat bubble → ask "what are your hours?" → confirm it answers from the knowledge
6. Ask something not in the knowledge ("do you ship to Mars?") → confirm it says it doesn't know and invites an email
7. Click "Leave your email", enter an email → confirm "we'll be in touch"
8. Back on `/dashboard`, reload → confirm the lead appears under "Captured leads"
9. Delete `public/widget-test.html` when done

- [ ] **Step 3: Commit any fixes, then deploy**

```bash
git add -A
git commit -m "chore: support agent v1 verified"
git push
```

- [ ] **Step 4: Production smoke test**

After Railway deploys (~2-3 min), confirm `https://nexara-agents-production.up.railway.app/dashboard` redirects to login when logged out, and that `/widget.js` loads (200) at `https://nexara-agents-production.up.railway.app/widget.js`.

---

## Done

A working, embeddable AI support bot: owners configure it on `/dashboard`, drop one script tag on their site, visitors chat and get answers from the owner's knowledge, and emails are captured as leads. 36 tests passing.
