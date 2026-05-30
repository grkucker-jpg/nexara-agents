# Nexara Billing (Stripe) — Design Spec
**Date:** 2026-05-30
**Status:** Approved

## Overview

Add Free and Pro ($49/mo) plans to Nexara, metered by bot replies per month, backed by real Stripe subscriptions (built/tested in Stripe test mode first). Free = 100 replies/month, Pro = 2,000. When a free account exceeds its cap, the bot stops calling the AI and instead returns a friendly message inviting the visitor to leave their email — graceful degradation, never a hard error.

Pricing is intentionally a one-line constant change (start $49 freemium, adjust later).

## Plans

| Plan | Price | Replies/month |
|------|-------|---------------|
| free | $0 | 100 |
| pro | $49/mo | 2,000 |

Constants: `FREE_LIMIT = 100`, `PRO_LIMIT = 2000`.

## Data Model

Two new Supabase tables (RLS on, backend-mediated via service role, same pattern as existing tables).

`subscriptions` (one row per user):
| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid PRIMARY KEY | references auth.users(id) on delete cascade |
| plan | text | 'free' or 'pro', default 'free' |
| stripe_customer_id | text | nullable |
| stripe_subscription_id | text | nullable |
| status | text | nullable (e.g. 'active', 'canceled') |
| updated_at | timestamptz | default now() |

`usage` (replies per user per month):
| Column | Type | Notes |
|--------|------|-------|
| user_id | uuid | references auth.users(id) on delete cascade |
| period | text | 'YYYY-MM' |
| count | int | default 0 |
| PRIMARY KEY (user_id, period) | | |

A user with no `subscriptions` row is treated as Free everywhere (safe default).

## Backend Modules

- `src/stripe.ts` — Stripe client init (uses `STRIPE_SECRET_KEY`); `createCheckoutSession(userId, customerId?)` (mode 'subscription', line item `STRIPE_PRICE_ID`, `client_reference_id`=userId, metadata `{ user_id }`, success_url `${BASE}/dashboard?upgraded=1`, cancel_url `${BASE}/dashboard`); `createPortalSession(customerId)` (return_url `${BASE}/dashboard`); `verifyWebhook(rawBody, sig)` (uses `STRIPE_WEBHOOK_SECRET`, returns the parsed event). BASE comes from `PUBLIC_URL` env or defaults to the Railway URL.
- `src/billing.ts` — `getSubscription(userId)` returns `{ plan, stripe_customer_id, stripe_subscription_id, status }` or a default `{ plan: 'free' }` when no row; `setPlan(userId, fields)` upserts the subscriptions row on user_id conflict.
- `src/usage.ts` — `getUsage(userId)` returns this month's count (0 if none); `incrementUsage(userId)` upserts (user_id, currentPeriod) and increments count; `checkLimit(userId)` returns `{ plan, used, limit, allowed }` where limit is FREE_LIMIT/PRO_LIMIT by plan and allowed = used < limit. Period helper = `new Date().toISOString().slice(0,7)`.

`src/bots.ts` change: `getBotById` also selects `user_id` so `/api/chat` can find the owner. `Bot` interface gains `user_id: string`. (getBotByUser may also include it.) The public `/api/chat` response still returns only `{ reply }` — user_id is never sent to visitors.

## Server Endpoints (`src/server.ts`)

- `POST /api/stripe-webhook` — registered with `express.raw({ type: 'application/json' })` **before** the global `express.json()` so the raw body is available for signature verification. Verifies signature (400 on failure). On `checkout.session.completed`: read `client_reference_id` (userId), `customer`, `subscription` → `setPlan(userId, { plan:'pro', stripe_customer_id, stripe_subscription_id, status:'active' })`. On `customer.subscription.deleted` (or status canceled/unpaid): set plan 'free'. On `customer.subscription.updated`: sync status. Always 200 on handled events; processing errors are logged but still return 200.
- `POST /api/checkout` (requireAuth) — get/create the user's subscription row; create a Checkout Session; return `{ url }`.
- `POST /api/billing-portal` (requireAuth) — requires existing `stripe_customer_id`; create a portal session; return `{ url }` (400 if no customer yet).
- `GET /api/account` (requireAuth) — returns `{ plan, used, limit }` from `checkLimit(userId)`.
- `POST /api/chat` (modified) — after `getBotById`, call `checkLimit(bot.user_id)`. If not allowed: return `{ reply: "Thanks for reaching out! Please leave your email below and our team will follow up with you shortly.", limitReached: true }` without calling Groq or incrementing. If allowed: `answer(...)`, then `incrementUsage(bot.user_id)`, return `{ reply }`.

## Dashboard UI (`public/dashboard.html`)

- New **"Plan & usage"** card at the top: shows plan name + a usage bar ("47 / 100 replies this month").
- Free users see **"Upgrade to Pro — $49/mo"** button → POST `/api/checkout` → redirect to returned Stripe URL.
- Pro users see **"Manage billing"** button → POST `/api/billing-portal` → redirect.
- On load, fetch `GET /api/account` to populate the card. If `?upgraded=1` in URL, show a "Welcome to Pro 🎉" note and reload account state.

## Error Handling
- Checkout/portal Stripe failure → 500; dashboard shows "Couldn't start checkout, please try again."
- Webhook invalid signature → 400 (Stripe will retry). Handler errors after valid signature → logged, return 200 (avoid retry storms on our bugs).
- Over-limit chat → graceful email-capture reply (no error surfaced to visitor).
- No subscription row → treated as Free (safe default), so a brand-new user just works.
- `billing-portal` with no `stripe_customer_id` → 400 with a clear message.

## Testing
- `src/billing.ts` — get returns default free when no row; setPlan upserts on user_id (mocked Supabase).
- `src/usage.ts` — incrementUsage upserts current period; checkLimit returns allowed=true under limit and false at/over limit for both free (100) and pro (2000) (mocked Supabase).
- `src/stripe.ts` — createCheckoutSession + createPortalSession call Stripe with correct params (mocked Stripe SDK).
- Existing 36 tests remain green.

## Environment Variables (local `.env` + Railway)
```
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_ID=price_...
STRIPE_WEBHOOK_SECRET=whsec_...
PUBLIC_URL=https://nexara-agents-production.up.railway.app
```

## Manual Setup (user, guided step by step)
1. Create a free Stripe account.
2. Create Product "Nexara Pro" with a $49/month recurring price → copy the **Price ID** (`price_...`).
3. Copy the test-mode **Secret key** (`sk_test_...`).
4. Add a webhook endpoint → URL `${PUBLIC_URL}/api/stripe-webhook`, events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` → copy the **Signing secret** (`whsec_...`).
5. Run SQL to create `subscriptions` + `usage` tables (provided in plan).
6. Add the 4 env vars to `.env` and Railway.

## Out of Scope (later)
- Annual billing / multiple paid tiers
- Proration edge cases beyond what Stripe handles automatically
- Usage-based overage billing (hard cap only for now)
- Dunning emails (Stripe handles basic retries)
- Per-bot (vs per-user) limits — usage is per user/account (one bot per user in current product)
