# Nexara Accounts + Run History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Supabase email/password accounts and persistent run history, gating the agent runner behind login and saving every run to the user's account.

**Architecture:** Supabase provides hosted Postgres + Auth. The browser uses the Supabase JS SDK for login (storing an access token). The Express backend verifies that token on protected endpoints, runs the agent, and writes runs to a `runs` table scoped by user id.

**Tech Stack:** Node + TypeScript, Express, `@supabase/supabase-js`, Supabase (Postgres + Auth), Vitest, Groq via OpenAI SDK (existing).

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/supabase.ts` | Create Supabase admin client (service-role key) |
| `src/auth.ts` | `requireAuth` Express middleware — verify Bearer token, attach userId |
| `src/runs.ts` | `saveRun()` + `getRuns()` against the `runs` table |
| `src/server.ts` | Wire config endpoint, auth middleware, history endpoint, serve pages (modify) |
| `public/login.html` | Login/signup page (Supabase JS SDK) |
| `public/app.html` | Add session gate + send Bearer token (modify) |
| `public/history.html` | Render the user's past runs |
| `tests/runs.test.ts` | Unit tests for saveRun/getRuns (mocked Supabase) |
| `tests/auth.test.ts` | Unit tests for requireAuth (mocked Supabase) |

---

## Task 1: Supabase Project Setup (MANUAL — user does this)

This task is performed by the human, not an agent. It provisions the database and gives us the three keys.

- [ ] **Step 1: Create a Supabase project**

Go to https://supabase.com → sign up (free) → **New Project**. Name it `nexara`, set a database password (save it somewhere), pick the closest region. Wait ~2 min for it to provision.

- [ ] **Step 2: Create the `runs` table**

In the Supabase dashboard → **SQL Editor** → **New query** → paste and **Run**:

```sql
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workflow text not null,
  input jsonb not null default '{}'::jsonb,
  output text not null default '',
  created_at timestamptz not null default now()
);

alter table public.runs enable row level security;

create index runs_user_id_created_at_idx on public.runs (user_id, created_at desc);
```

Note: RLS is enabled with NO policies, which means the anon/public key cannot read or write the table. The backend uses the service-role key, which bypasses RLS. This is intentional — all access is backend-mediated.

- [ ] **Step 3: Collect the three keys**

In Supabase dashboard → **Project Settings** → **API**:
- **Project URL** → this is `SUPABASE_URL`
- **Project API keys → `anon` `public`** → this is `SUPABASE_ANON_KEY`
- **Project API keys → `service_role` `secret`** → this is `SUPABASE_SERVICE_ROLE_KEY` (keep secret!)

- [ ] **Step 4: Add keys to local `.env`**

Append to `C:\Users\jskuc\nexara-agents\.env`:
```
SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

- [ ] **Step 5: Add the same three keys to Railway**

Railway → nexara-agents → **Variables** → **Raw Editor** → add the three lines → **Update Variables** → click **Deploy**.

When all five steps are done, the human signals the controller to proceed to Task 2.

---

## Task 2: Install Supabase SDK + Admin Client

**Files:**
- Modify: `package.json` (via npm)
- Create: `src/supabase.ts`

- [ ] **Step 1: Install the Supabase SDK**

```bash
cd C:\Users\jskuc\nexara-agents
npm install @supabase/supabase-js
```

Expected: added to dependencies, no errors.

- [ ] **Step 2: Create the admin client module**

Create `src/supabase.ts`:
```ts
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import 'dotenv/config'

let cached: SupabaseClient | null = null

// Backend Supabase client using the service-role key. Bypasses Row-Level Security,
// so all callers MUST scope queries by the authenticated user id themselves.
export function getSupabaseAdmin(): SupabaseClient {
  if (cached) return cached
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set')
  }
  cached = createClient(url, key, { auth: { persistSession: false } })
  return cached
}
```

- [ ] **Step 3: Verify it compiles**

```bash
npx tsc --noEmit
```
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json src/supabase.ts
git commit -m "feat: supabase admin client"
```

---

## Task 3: Runs Module (saveRun + getRuns)

**Files:**
- Create: `src/runs.ts`
- Create: `tests/runs.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/runs.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockSelect = vi.fn()
const mockEq = vi.fn()
const mockOrder = vi.fn()

// Mock the admin client: from('runs') returns an object with insert/select chains.
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      insert: mockInsert,
      select: mockSelect,
    }),
  }),
}))

import { saveRun, getRuns } from '../src/runs'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockResolvedValue({ error: null })
  // select().eq().order() chain
  mockOrder.mockResolvedValue({ data: [{ id: '1', workflow: 'email-triage' }], error: null })
  mockEq.mockReturnValue({ order: mockOrder })
  mockSelect.mockReturnValue({ eq: mockEq })
})

describe('saveRun', () => {
  it('inserts a row with the user id, workflow, input, and output', async () => {
    await saveRun('user-123', 'email-triage', { subject: 'Hi' }, '{"category":"support"}')
    expect(mockInsert).toHaveBeenCalledWith({
      user_id: 'user-123',
      workflow: 'email-triage',
      input: { subject: 'Hi' },
      output: '{"category":"support"}',
    })
  })

  it('throws when Supabase returns an error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'insert failed' } })
    await expect(
      saveRun('user-123', 'email-triage', {}, '')
    ).rejects.toThrow('insert failed')
  })
})

describe('getRuns', () => {
  it('fetches runs scoped to the user id, newest first', async () => {
    const runs = await getRuns('user-123')
    expect(mockSelect).toHaveBeenCalled()
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123')
    expect(mockOrder).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(runs).toEqual([{ id: '1', workflow: 'email-triage' }])
  })

  it('throws when Supabase returns an error', async () => {
    mockOrder.mockResolvedValueOnce({ data: null, error: { message: 'select failed' } })
    await expect(getRuns('user-123')).rejects.toThrow('select failed')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- tests/runs.test.ts
```
Expected: FAIL — `Cannot find module '../src/runs'`

- [ ] **Step 3: Implement the runs module**

Create `src/runs.ts`:
```ts
import { getSupabaseAdmin } from './supabase'

export interface RunRecord {
  id: string
  workflow: string
  input: Record<string, unknown>
  output: string
  created_at: string
}

export async function saveRun(
  userId: string,
  workflow: string,
  input: Record<string, unknown>,
  output: string
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('runs')
    .insert({ user_id: userId, workflow, input, output })
  if (error) throw new Error(error.message)
}

export async function getRuns(userId: string): Promise<RunRecord[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('runs')
    .select('id, workflow, input, output, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as RunRecord[]
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/runs.test.ts
```
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/runs.ts tests/runs.test.ts
git commit -m "feat: runs persistence — saveRun and getRuns"
```

---

## Task 4: Auth Middleware

**Files:**
- Create: `src/auth.ts`
- Create: `tests/auth.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/auth.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    auth: { getUser: mockGetUser },
  }),
}))

import { requireAuth } from '../src/auth'

function mockRes() {
  const res: any = {}
  res.status = vi.fn().mockReturnValue(res)
  res.json = vi.fn().mockReturnValue(res)
  return res
}

beforeEach(() => vi.clearAllMocks())

describe('requireAuth', () => {
  it('attaches userId and calls next when token is valid', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'user-123' } }, error: null })
    const req: any = { headers: { authorization: 'Bearer good-token' } }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(mockGetUser).toHaveBeenCalledWith('good-token')
    expect(req.userId).toBe('user-123')
    expect(next).toHaveBeenCalled()
    expect(res.status).not.toHaveBeenCalled()
  })

  it('returns 401 when no Authorization header is present', async () => {
    const req: any = { headers: {} }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(next).not.toHaveBeenCalled()
  })

  it('returns 401 when the token is invalid', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: { message: 'bad token' } })
    const req: any = { headers: { authorization: 'Bearer bad-token' } }
    const res = mockRes()
    const next = vi.fn()

    await requireAuth(req, res, next)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(next).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- tests/auth.test.ts
```
Expected: FAIL — `Cannot find module '../src/auth'`

- [ ] **Step 3: Implement the middleware**

Create `src/auth.ts`:
```ts
import type { Request, Response, NextFunction } from 'express'
import { getSupabaseAdmin } from './supabase'

// Express request augmented with the authenticated user id.
export interface AuthedRequest extends Request {
  userId?: string
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) {
    res.status(401).json({ error: 'Not authenticated' })
    return
  }
  const { data, error } = await getSupabaseAdmin().auth.getUser(token)
  if (error || !data.user) {
    res.status(401).json({ error: 'Invalid or expired session' })
    return
  }
  req.userId = data.user.id
  next()
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- tests/auth.test.ts
```
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/auth.ts tests/auth.test.ts
git commit -m "feat: requireAuth middleware"
```

---

## Task 5: Wire Server — config, auth-gated run, history

**Files:**
- Modify: `src/server.ts`

- [ ] **Step 1: Replace `src/server.ts` with the wired version**

Replace the entire contents of `src/server.ts` with:
```ts
import express from 'express'
import path from 'path'
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'
import { addToWaitlist } from './waitlist'
import { requireAuth, AuthedRequest } from './auth'
import { saveRun, getRuns } from './runs'

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '../public')))

// Pages
app.get('/app', (_req, res) => res.sendFile(path.join(__dirname, '../public/app.html')))
app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, '../public/login.html')))
app.get('/history', (_req, res) => res.sendFile(path.join(__dirname, '../public/history.html')))

// Public config for the browser Supabase SDK (anon key is safe to expose).
app.get('/api/config', (_req, res) => {
  res.json({
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  })
})

// Run an agent — requires login, saves the run to history (best-effort).
app.post('/api/run', requireAuth, async (req: AuthedRequest, res) => {
  const { workflow, input } = req.body
  try {
    let result
    if (workflow === 'email-triage')          result = await runEmailTriage(input)
    else if (workflow === 'lead-enrichment')  result = await runLeadEnrichment(input)
    else if (workflow === 'slack-notifier')   result = await runSlackNotifier(input)
    else return res.status(400).json({ error: `Unknown workflow: ${workflow}` })

    try {
      await saveRun(req.userId!, workflow, input, result.output)
    } catch (saveErr) {
      console.error('[history] failed to save run:', saveErr)
    }

    res.json({ output: result.output })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// The logged-in user's run history.
app.get('/api/history', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const runs = await getRuns(req.userId!)
    res.json({ runs })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

app.post('/api/waitlist', async (req, res) => {
  try {
    await addToWaitlist(req.body?.email)
    res.json({ ok: true })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not join waitlist.' })
  }
})

// Railway's generated domain for this service forwards to port 3000, so we bind there.
const PORT = 3000
app.listen(PORT, '0.0.0.0', () => console.log(`Nexara running on port ${PORT}`))
```

- [ ] **Step 2: Verify it compiles**

```bash
npx tsc --noEmit
```
Expected: no errors.

- [ ] **Step 3: Run the full test suite (nothing should break)**

```bash
npm test
```
Expected: all tests pass (20 existing + 4 runs + 3 auth = 27).

- [ ] **Step 4: Commit**

```bash
git add src/server.ts
git commit -m "feat: auth-gated run endpoint, config and history endpoints"
```

---

## Task 6: Login / Signup Page

**Files:**
- Create: `public/login.html`

- [ ] **Step 1: Create the login page**

Create `public/login.html`:
```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Nexara — Sign in</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet"/>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
  <style>
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Inter',sans-serif;background:#060612;color:#E2E8F0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
    .blob{position:fixed;border-radius:50%;filter:blur(120px);opacity:.12;pointer-events:none}
    .blob-1{width:600px;height:600px;background:#7C3AED;top:-150px;left:-150px}
    .blob-2{width:500px;height:500px;background:#2563EB;bottom:-100px;right:-100px}
    .card{position:relative;z-index:10;width:100%;max-width:400px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:20px;padding:36px;backdrop-filter:blur(12px)}
    .logo{display:flex;align-items:center;gap:10px;justify-content:center;margin-bottom:8px}
    .logo-icon{width:32px;height:32px;border-radius:8px;background:linear-gradient(135deg,#7C3AED,#4F46E5);box-shadow:0 0 20px rgba(124,58,237,.4);display:flex;align-items:center;justify-content:center}
    .logo-text{font-size:20px;font-weight:800;color:#fff}
    .subtitle{text-align:center;color:#64748B;font-size:14px;margin-bottom:28px}
    .tabs{display:flex;gap:8px;margin-bottom:24px}
    .tab{flex:1;padding:10px;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer;border:1px solid rgba(255,255,255,.08);background:transparent;color:#64748B;transition:all .2s}
    .tab.active{background:rgba(124,58,237,.15);border-color:rgba(167,139,250,.35);color:#A78BFA}
    label{display:block;font-size:12px;font-weight:600;color:#94A3B8;margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px}
    input{width:100%;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:12px 14px;color:#E2E8F0;font-family:inherit;font-size:14px;outline:none;margin-bottom:16px;transition:border-color .2s}
    input:focus{border-color:rgba(167,139,250,.5)}
    .btn{width:100%;padding:13px;background:linear-gradient(135deg,#7C3AED,#4F46E5);box-shadow:0 0 24px rgba(124,58,237,.35);border:none;border-radius:12px;color:#fff;font-size:15px;font-weight:700;cursor:pointer;transition:all .2s}
    .btn:hover:not(:disabled){box-shadow:0 0 40px rgba(124,58,237,.55)}
    .btn:disabled{opacity:.6;cursor:not-allowed}
    .status{text-align:center;font-size:13px;margin-top:16px;min-height:18px}
    .home-link{display:block;text-align:center;color:#64748B;font-size:13px;margin-top:20px;text-decoration:none}
    .home-link:hover{color:#94A3B8}
  </style>
</head>
<body>
  <div class="blob blob-1"></div>
  <div class="blob blob-2"></div>
  <div class="card">
    <div class="logo">
      <div class="logo-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
      <span class="logo-text">Nexara</span>
    </div>
    <p class="subtitle">Sign in to run your AI agents</p>

    <div class="tabs">
      <button class="tab active" id="tab-login" onclick="setMode('login')">Log in</button>
      <button class="tab" id="tab-signup" onclick="setMode('signup')">Sign up</button>
    </div>

    <form id="auth-form">
      <label>Email</label>
      <input type="email" id="email" required placeholder="you@company.com"/>
      <label>Password</label>
      <input type="password" id="password" required placeholder="••••••••" minlength="6"/>
      <button type="submit" class="btn" id="submit-btn">Log in</button>
    </form>
    <p class="status" id="status"></p>
    <a href="/" class="home-link">← Back to home</a>
  </div>

  <script>
    let mode = 'login'
    let supabase

    async function init() {
      const cfg = await fetch('/api/config').then(r => r.json())
      supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
      // If already logged in, go straight to the app.
      const { data } = await supabase.auth.getSession()
      if (data.session) window.location.href = '/app'
    }

    function setMode(m) {
      mode = m
      document.getElementById('tab-login').classList.toggle('active', m === 'login')
      document.getElementById('tab-signup').classList.toggle('active', m === 'signup')
      document.getElementById('submit-btn').textContent = m === 'login' ? 'Log in' : 'Sign up'
      document.getElementById('status').textContent = ''
    }

    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault()
      const email = document.getElementById('email').value
      const password = document.getElementById('password').value
      const btn = document.getElementById('submit-btn')
      const status = document.getElementById('status')
      btn.disabled = true
      status.style.color = '#64748B'
      status.textContent = 'Please wait...'

      try {
        let result
        if (mode === 'signup') {
          result = await supabase.auth.signUp({ email, password })
        } else {
          result = await supabase.auth.signInWithPassword({ email, password })
        }
        if (result.error) {
          status.style.color = '#F87171'
          status.textContent = result.error.message
        } else if (mode === 'signup' && !result.data.session) {
          status.style.color = '#34D399'
          status.textContent = 'Account created! You can now log in.'
          setMode('login')
        } else {
          window.location.href = '/app'
        }
      } catch (err) {
        status.style.color = '#F87171'
        status.textContent = 'Something went wrong. Try again.'
      } finally {
        btn.disabled = false
      }
    })

    init()
  </script>
</body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add public/login.html
git commit -m "feat: login/signup page"
```

---

## Task 7: Gate the App Page + Send Token

**Files:**
- Modify: `public/app.html`

- [ ] **Step 1: Add the Supabase SDK script tag**

In `public/app.html`, find this line in the `<head>`:
```html
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet"/>
```
Add immediately after it:
```html
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
```

- [ ] **Step 2: Add nav auth controls**

In `public/app.html`, find the nav block:
```html
    <span class="logo-text">Nexara</span>
    <span class="badge">Live Demo</span>
  </nav>
```
Replace it with:
```html
    <span class="logo-text">Nexara</span>
    <span class="badge">Agents</span>
    <div style="margin-left:auto;display:flex;align-items:center;gap:16px">
      <a href="/history" style="color:#94A3B8;font-size:13px;text-decoration:none">History</a>
      <span id="user-email" style="color:#64748B;font-size:13px"></span>
      <button id="logout-btn" style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:#CBD5E1;font-size:13px;padding:6px 14px;border-radius:8px;cursor:pointer">Log out</button>
    </div>
  </nav>
```

- [ ] **Step 3: Add the auth gate + token-aware run call**

In `public/app.html`, find the opening of the main script block:
```html
  <script>
    let currentTab = 'email-triage'
```
Replace it with:
```html
  <script>
    let currentTab = 'email-triage'
    let supabase = null
    let accessToken = null

    async function initAuth() {
      const cfg = await fetch('/api/config').then(r => r.json())
      supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
      const { data } = await supabase.auth.getSession()
      if (!data.session) { window.location.href = '/login'; return }
      accessToken = data.session.access_token
      document.getElementById('user-email').textContent = data.session.user.email
      document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut()
        window.location.href = '/login'
      })
    }
    initAuth()
```

- [ ] **Step 4: Send the token with the run request**

In `public/app.html`, find the fetch call inside the `run()` function:
```js
        const res = await fetch('/api/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workflow, input: getInput(workflow) }),
        })
```
Replace it with:
```js
        const res = await fetch('/api/run', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + accessToken,
          },
          body: JSON.stringify({ workflow, input: getInput(workflow) }),
        })
        if (res.status === 401) { window.location.href = '/login'; return }
```

- [ ] **Step 5: Commit**

```bash
git add public/app.html
git commit -m "feat: gate app behind login, send auth token with runs"
```

---

## Task 8: History Page

**Files:**
- Create: `public/history.html`

- [ ] **Step 1: Create the history page**

Create `public/history.html`:
```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Nexara — Run History</title>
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
    main{max-width:900px;margin:0 auto;padding:100px 24px 60px}
    h1{font-size:32px;font-weight:900;margin-bottom:8px;letter-spacing:-1px}
    .sub{color:#64748B;margin-bottom:32px}
    .run{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:20px;margin-bottom:14px}
    .run-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
    .wf{font-weight:700;color:#A78BFA;font-size:14px;text-transform:capitalize}
    .ts{color:#64748B;font-size:12px}
    .row{font-size:13px;color:#94A3B8;margin-bottom:6px}
    .k{color:#64748B;text-transform:uppercase;font-size:11px;letter-spacing:.5px}
    pre{font-family:'JetBrains Mono',monospace;font-size:12px;color:#CBD5E1;white-space:pre-wrap;word-break:break-word;background:rgba(0,0,0,.3);padding:12px;border-radius:8px;margin-top:8px}
    .empty{text-align:center;color:#64748B;padding:60px 20px}
    .empty a{color:#A78BFA;text-decoration:none}
    .navlink{color:#94A3B8;font-size:13px;text-decoration:none;margin-left:auto}
  </style>
</head>
<body>
  <div class="blob blob-1"></div>
  <nav>
    <div class="logo-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></div>
    <span class="logo-text">Nexara</span>
    <a href="/app" class="navlink">← Back to agents</a>
  </nav>
  <main>
    <h1>Run History</h1>
    <p class="sub">Every agent run saved to your account.</p>
    <div id="list"></div>
  </main>

  <script>
    async function init() {
      const cfg = await fetch('/api/config').then(r => r.json())
      const supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
      const { data } = await supabase.auth.getSession()
      if (!data.session) { window.location.href = '/login'; return }

      const res = await fetch('/api/history', {
        headers: { 'Authorization': 'Bearer ' + data.session.access_token },
      })
      if (res.status === 401) { window.location.href = '/login'; return }
      const { runs } = await res.json()
      const list = document.getElementById('list')

      if (!runs || runs.length === 0) {
        list.innerHTML = '<div class="empty">No runs yet. <a href="/app">Run your first agent →</a></div>'
        return
      }

      list.innerHTML = runs.map(r => `
        <div class="run">
          <div class="run-head">
            <span class="wf">${r.workflow.replace('-', ' ')}</span>
            <span class="ts">${new Date(r.created_at).toLocaleString()}</span>
          </div>
          <div class="row"><span class="k">Input</span></div>
          <pre>${escapeHtml(JSON.stringify(r.input, null, 2))}</pre>
          <div class="row" style="margin-top:8px"><span class="k">Result</span></div>
          <pre>${escapeHtml(r.output)}</pre>
        </div>
      `).join('')
    }

    function escapeHtml(s) {
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    }

    init()
  </script>
</body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add public/history.html
git commit -m "feat: run history page"
```

---

## Task 9: Update Landing CTAs + End-to-End Verification

**Files:**
- Modify: `public/index.html`

- [ ] **Step 1: Point the "try the live demo" link at login**

In `public/index.html`, the CTAs currently point to `/app`. Since `/app` now redirects unauthenticated users to `/login` automatically, no change is strictly required — but update the hero "Watch 2-min demo" / demo links to `/login` for a cleaner first impression. Find each `href="/app"` and leave them as-is (the redirect handles it). No code change needed; this step is a verification that the funnel works.

- [ ] **Step 2: Local end-to-end test**

```bash
npm run dev
```
Then in a browser at `http://localhost:3000`:
1. Visit `/app` → should redirect to `/login`
2. Sign up with a test email + password → returns to login with "Account created"
3. Log in → lands on `/app` showing your email in the nav
4. Run email-triage → result appears
5. Click History → see the run you just did
6. Log out → redirected to `/login`

- [ ] **Step 3: Run full test suite**

```bash
npm test
```
Expected: 27 tests pass.

- [ ] **Step 4: Commit and push (triggers Railway deploy)**

```bash
git add -A
git commit -m "chore: accounts + history complete"
git push
```

- [ ] **Step 5: Verify on production**

After Railway finishes (~2-3 min), visit `https://nexara-agents-production.up.railway.app/app` → should redirect to `/login`. Sign up, log in, run an agent, check history.

---

## Done

At this point:
- Email/password accounts via Supabase
- `/app` gated behind login
- Every run saved to the user's history
- History page showing past runs
- 27 tests passing
