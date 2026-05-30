# Nexara Support Agent (v1) — Design Spec
**Date:** 2026-05-30
**Status:** Approved

## Overview

The first real, sellable Nexara product: an embeddable AI customer-support chat bot. A logged-in business owner configures a bot (names it + pastes their knowledge), copies a one-line script tag onto their website, and a chat widget appears that answers their visitors' questions 24/7 using only that knowledge — and captures visitor emails when it can't help.

Chosen over Inbox Manager / Booking Assistant because those require Google's multi-week OAuth verification for restricted Gmail/Calendar scopes. The Support Agent is fully self-contained (no third-party OAuth), broadest market, clearest pay-for value.

## Architecture

```
OWNER DASHBOARD (logged in)            EMBED WIDGET (public, on customer site)
  /dashboard                             widget.js → chat bubble + window
  - name bot, paste knowledge                │
  - copy embed snippet                       ▼
  - view captured leads                  PUBLIC API (CORS, no login)
                                           POST /api/chat → Groq answers from knowledge
                                           POST /api/lead → saves visitor email
```

Built on the existing foundation (Express, Supabase, Groq via `src/groq.ts`, accounts via `src/auth.ts`). The existing `/app` agents demo and all auth stay unchanged.

### New backend modules (one responsibility each)
- `src/bots.ts` — `getBotByUser(userId)`, `upsertBot(userId, name, knowledge)`, `getBotById(botId)` (public lookup, returns name + knowledge only)
- `src/leads.ts` — `saveLead(botId, email, message)`, `getLeadsByUser(userId)` (joins through the user's bot)
- `src/support-chat.ts` — `answer(botName, knowledge, messages)`: a single Groq chat completion that answers strictly from the knowledge

### New pages/assets
- `public/dashboard.html` — owner control panel: bot name + knowledge editor, embed snippet display, captured-leads list
- `public/widget.js` — embeddable chat widget, plain JS, injects scoped CSS (Nexara dark style), no framework

### Server additions (`src/server.ts`)
- Auth'd (requireAuth): `GET /api/bot`, `PUT /api/bot`, `GET /api/leads`
- Public + CORS (`Access-Control-Allow-Origin: *`): `POST /api/chat`, `POST /api/lead`
- Serve `/widget.js` with `Access-Control-Allow-Origin: *`
- `GET /dashboard` serves dashboard.html

## Data Model

`bots` (one row per user):
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | default gen_random_uuid() — public bot ID used in embed |
| user_id | uuid UNIQUE | references auth.users(id) on delete cascade |
| name | text | shown in widget header |
| knowledge | text | the pasted content the bot answers from |
| created_at | timestamptz | default now() |

`leads`:
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | default gen_random_uuid() |
| bot_id | uuid | references bots(id) on delete cascade |
| email | text | visitor email |
| message | text | what they were asking (follow-up context) |
| created_at | timestamptz | default now() |

RLS enabled on both; all access backend-mediated via service role. Owner queries scoped by user_id. Public endpoints look up bots by public `id` only and never return user_id.

## Widget & Chat Flow

Embed snippet:
```html
<script src="https://nexara-agents-production.up.railway.app/widget.js" data-bot-id="THEIR-BOT-ID"></script>
```

widget.js behavior:
1. Reads `data-bot-id` from its own script tag
2. Injects floating bubble (bottom-right) + chat window with scoped CSS
3. Visitor types → POST `{ botId, messages }` to `/api/chat` → render reply
4. Keeps short conversation in memory, sends back each turn for context
5. Always shows a subtle "✉ Leave your email" affordance; on email submit → POST `{ botId, email, message }` to `/api/lead` → "Thanks, we'll be in touch"

`/api/chat` logic:
1. Look up bot by botId → knowledge + name (404 if not found)
2. Groq system prompt: "You are {name}'s support assistant. Answer ONLY using the KNOWLEDGE below. If the answer isn't there, say you don't have that info and invite them to leave their email for the team. Be concise and friendly. KNOWLEDGE: {knowledge}"
3. Return `{ reply }`

Lead capture is always available in the widget (not gated on fragile AI flags); the bot is merely prompted to point stuck visitors to it.

## Error Handling
- `/api/chat`: missing/empty message → 400; unknown botId → 404; Groq failure → 500 `{ error }`, widget shows "Something went wrong, please try again."
- `/api/lead`: invalid email (regex) → 400; unknown botId → 404.
- Bot with empty knowledge → system prompt still works; bot will say it can't help and invite an email.
- `PUT /api/bot`: creates the bot row if none exists for the user (upsert), else updates.
- Widget network errors → inline "Something went wrong" message, input stays usable.

## Testing
- `src/bots.ts` — unit tests (mocked Supabase): upsert scopes to user_id; getBotByUser returns the row; getBotById returns name+knowledge.
- `src/leads.ts` — unit tests (mocked Supabase): saveLead inserts bot_id/email/message; getLeadsByUser scoped through the user's bot.
- `src/support-chat.ts` — unit test (mocked Groq client): answer() includes the knowledge in the system prompt and returns the model's reply text.
- Existing 27 tests remain green.

## Out of Scope (later)
- Website crawling / file upload (paste only for v1)
- Embeddings / RAG (knowledge injected directly into prompt; cap ~12k chars)
- Multiple bots per user
- Conversation history storage / analytics
- Widget theming/customization
- Rate limiting / abuse protection on public endpoints (known v1 tradeoff: bot id is semi-public)
- Billing / payments

## Environment
No new env vars. Reuses GROQ_API_KEY and the Supabase keys already set locally and on Railway.

## Manual setup required (user)
Run SQL in Supabase to create the `bots` and `leads` tables (provided in the implementation plan).
