# Nexara Accounts + Run History — Design Spec
**Date:** 2026-05-29
**Status:** Approved
**Sub-project:** 1 of 3 (medium-term). Unlocks: custom workflow builder, webhook triggers.

## Overview

Add user accounts (Supabase Auth, email + password) and persistent run history (Supabase Postgres) to Nexara. Gate the agent runner (`/app`) behind login. Every workflow run a logged-in user performs is saved to their account and viewable on a history page.

## Why Supabase

User cannot purchase API credits and is on a free budget. Supabase gives free hosted Postgres + built-in auth (password hashing, sessions) in one service. Alternative (Railway Postgres + hand-rolled auth) was rejected as more code to write and secure.

## Architecture

```
Browser                          Express (Railway)              Supabase
/login  ──signup/login──────────────────────────────────────►  Auth (auth.users)
   │     (Supabase JS SDK → access token in browser)
   ▼
/app   ──run + Bearer token───► requireAuth (verify) ────────► verify user
                                 run agent (Groq)
                                 saveRun ────────────────────► runs table
/history ──get runs + token───► requireAuth ─────────────────► read runs (scoped)
```

### New backend modules (each one responsibility)
- `src/supabase.ts` — creates the Supabase admin client using the service-role key. Used by backend for DB access and token verification.
- `src/auth.ts` — `requireAuth` Express middleware. Reads `Authorization: Bearer <token>`, verifies via `supabase.auth.getUser(token)`, attaches `req.userId`. Missing/invalid → 401.
- `src/runs.ts` — `saveRun(userId, workflow, input, output)` inserts a row; `getRuns(userId)` returns that user's runs newest-first.

### Frontend pages
- `public/login.html` — combined login/signup form (two tabs). Uses Supabase JS SDK from CDN. On success redirects to `/app`.
- `public/app.html` — updated: on load, redirect to `/login` if no session. Show user email + Log out + History link. Send Bearer token with each `/api/run` call.
- `public/history.html` — auth-gated. Fetches `/api/history`, renders past runs (workflow, timestamp, input, output) newest-first.

### Server changes (`src/server.ts`)
- `GET /api/config` — returns `{ supabaseUrl, supabaseAnonKey }` from env so the browser can init the Supabase SDK without keys in HTML/git.
- `GET /login`, `GET /history` — serve the new pages.
- `POST /api/run` — now wrapped with `requireAuth`. After a successful run, calls `saveRun`.
- `GET /api/history` — wrapped with `requireAuth`, returns `getRuns(req.userId)`.

## Data Model

Table `runs`:

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | default `gen_random_uuid()` |
| `user_id` | uuid | references `auth.users(id)` |
| `workflow` | text | e.g. "email-triage" |
| `input` | jsonb | form inputs |
| `output` | text | agent result |
| `created_at` | timestamptz | default `now()` |

Users live in Supabase's built-in `auth.users` — not managed by us.

### Security
- All DB access goes through the Express backend using the **service-role key**.
- Backend always scopes queries to the `userId` extracted from the verified token. One user can never read another's runs.
- Row-Level Security enabled on `runs` as a second layer (no anon access; backend uses service role).
- `SUPABASE_ANON_KEY` is safe in the browser (designed to be public, protected by RLS). Service-role key is backend-only.

## Auth Flow

**Signup/login:** `/login` page, two tabs. Calls `supabase.auth.signUp()` / `signInWithPassword()`. Supabase stores session token in browser. Success → redirect `/app`.

**Run agent:** `/app` checks session on load (no session → redirect `/login`). Sends `Authorization: Bearer <token>` to `/api/run`. Backend verifies → runs → saves → returns result.

**History:** `/history` checks session, fetches `/api/history`, renders runs newest-first.

## Error Handling
- No/invalid token on protected endpoint → `401`; browser redirects to `/login`.
- `saveRun` failure → agent result is **still returned**; save error is logged, not surfaced. A failed history write must not break a working run.
- Signup with existing email / weak password → Supabase error shown inline on the form.

## Environment Variables (added to Railway)
```
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
```

## Testing
- `src/runs.ts` — unit tested with mocked Supabase client: save inserts correct row; getRuns scopes to userId.
- `src/auth.ts` — unit tested: valid token attaches userId; missing/invalid token → 401.
- Existing 20 tool/workflow tests remain green.

## Out of Scope (later sub-projects)
- Custom workflow builder (sub-project 2)
- Webhook triggers (sub-project 3)
- Per-user API keys
- Password reset / email verification flows (Supabase provides; not wired into UI yet)
- Social login (Google etc.)

## Impact on Existing Behavior
- `/app` changes from public to login-required. Landing page CTAs that point to `/app` will now funnel through `/login` — standard SaaS signup flow. The "free public demo" framing becomes "sign up free to try."
