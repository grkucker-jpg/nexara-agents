# Nexara — Custom Websites Storefront — Design Spec
**Date:** 2026-05-31
**Status:** Approved

## Overview

Add a **Custom Websites** offering to the Nexara site: a storefront page with three fixed-price packages. The buyer picks a package, fills a project brief (what they want + contact info), then pays a one-time charge via Stripe Checkout. On payment, the order is saved and Nexara's operator (you) is emailed the full brief; the customer gets a confirmation. You then build the site by hand.

The AI agent is offered as an optional add-on at the normal Pro price ($49/mo). There is **no free month** and **no special provisioning** — a checkbox on the brief simply flags that the customer is interested, so you can set them up on the existing Pro plan during delivery. The agent requires no new billing code.

Honest constraint baked into the model: every website sale is real build work the operator owes. Pricing is fixed per package; scope is handled through the brief.

## Packages & Pricing

| Key | Label | Price (one-time) | Includes (marketing copy) |
|---|---|---|---|
| `starter` | Starter | $299 | 1–3 pages, mobile-friendly, contact form |
| `business` | Business *(popular)* | $649 | up to ~6 pages, custom design, basic SEO, social links |
| `premium` | Premium | $1,299 | everything in Business + booking, more pages, priority build |

Prices live in Stripe as **one-time** Prices; their IDs are read from env vars (mirrors the existing `STRIPE_PRICE_ID` subscription pattern). The three Stripe Prices will be created via the Stripe API during implementation, and the resulting IDs pasted into Railway env. Amounts are also stored on each order (`amount_cents`) so a later price change never rewrites historical orders.

## Data Model (manual SQL — one block)

```sql
create table if not exists public.website_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  package text not null,                       -- 'starter' | 'business' | 'premium'
  amount_cents integer not null,
  status text not null default 'pending',      -- 'pending' | 'paid'
  customer_name text not null,
  customer_email text not null,
  business_name text,
  brief text not null,
  wants_agent boolean not null default false,
  stripe_session_id text
);
alter table public.website_orders enable row level security;
-- No public policies: the backend uses the service-role key (bypasses RLS),
-- same as the bookings/availability tables. Browsers never read this table.
```

## Modules

### `src/website-orders.ts` (new)
- Exports a `PACKAGES` constant — the single source of truth for package metadata:
  ```ts
  export const PACKAGES = {
    starter:  { label: 'Starter',  amountCents: 29900,  priceEnv: 'STRIPE_PRICE_WEBSITE_STARTER'  },
    business: { label: 'Business', amountCents: 64900,  priceEnv: 'STRIPE_PRICE_WEBSITE_BUSINESS' },
    premium:  { label: 'Premium',  amountCents: 129900, priceEnv: 'STRIPE_PRICE_WEBSITE_PREMIUM' },
  } as const
  export type PackageKey = keyof typeof PACKAGES
  ```
- `WebsiteOrder` interface mirrors the table columns.
- `createOrder(input: { package: PackageKey; customerName: string; customerEmail: string; businessName?: string; brief: string; wantsAgent: boolean }): Promise<{ id: string }>` — inserts a `pending` row with `amount_cents` from `PACKAGES`, uses `.insert({...}).select('id').single()`.
- `attachSession(orderId: string, sessionId: string): Promise<void>` — stores the Stripe session id on the order (called right after the checkout session is created).
- `markOrderPaid(sessionId: string): Promise<WebsiteOrder | null>` — conditionally updates `status` from `pending` → `paid` matching `stripe_session_id`, returns the row **only if it actually transitioned** (`.eq('status','pending').select().maybeSingle()`). Returning null on a repeat call gives webhook idempotency (no duplicate emails).

### `src/website-notify.ts` (new)
- `notifyWebsiteOrder(order: WebsiteOrder): Promise<void>` — uses Resend + the same `FROM` / `baseUrl()` pattern as `booking-notify.ts`.
- Emails the **operator** (`process.env.ORDERS_EMAIL ?? 'grkucker@gmail.com'`): package label, price, customer name/email, business name, the full brief, and whether they want the agent.
- Emails the **customer**: a "Thanks — payment received, I'll be in touch shortly to start your site" confirmation, naming the package.
- Throws if a send errors (caller treats it as best-effort / fire-and-forget).

### `src/stripe.ts` (extend)
- Add `createWebsiteCheckoutSession(orderId: string, pkg: PackageKey, customerEmail: string): Promise<{ url: string; sessionId: string }>`:
  - `mode: 'payment'`, `line_items: [{ price: <env price id for pkg>, quantity: 1 }]`
  - `customer_email: customerEmail`
  - `metadata: { type: 'website_order', order_id: orderId }`
  - `success_url: ${baseUrl()}/websites?ordered=1`, `cancel_url: ${baseUrl()}/websites`
  - Returns both the URL and `session.id`.

### `src/server.ts` (extend)
- **New endpoint** `POST /api/website-order` (public, no auth):
  1. Validate: `package` is a key of `PACKAGES`; `name` non-empty; `email` matches the email regex already used by `/api/book`; `brief` non-empty (trimmed).
  2. `createOrder(...)` → get `id`.
  3. `createWebsiteCheckoutSession(id, package, email)` → `{ url, sessionId }`.
  4. `attachSession(id, sessionId)`.
  5. Respond `{ url }`. Client redirects the browser to `url`.
  - On any failure respond `{ error }` with 400 (validation) or 500 (server).
- **Webhook** (`/api/stripe-webhook`, `checkout.session.completed`): branch at the top —
  - If `s.metadata?.type === 'website_order'`: `const order = await markOrderPaid(s.id)`; if `order` is non-null, fire `notifyWebsiteOrder(order).catch(log)`. Return.
  - Else: the existing subscription logic (unchanged).

### `public/websites.html` (new)
- Standalone page styled to match `index.html` (same Tailwind CDN + shared visual tokens, dark theme, gradient text).
- Hero: "Custom websites, built for you — with optional AI built in."
- Three package cards (Starter / Business *popular* / Premium) with price + bullet list; each card's button preselects that package and scrolls to the brief form.
- Brief form fields: package (hidden/select, set by the card buttons), `business_name`, `brief` (textarea — "Tell me what you want: pages, style, examples you like, anything else"), `name`, `email`, and a `wants_agent` checkbox ("Add an AI support agent — $49/mo, set up after launch").
- Submit handler: `POST /api/website-order` with JSON body → on `{ url }`, `window.location = url`; on `{ error }`, show inline error. Same fetch/error style as the existing pages. (Use a non-colliding JS variable namespace — no top-level `let supabase`; this page needs no Supabase client.)
- A `?ordered=1` query param shows a "Payment received — check your email" banner.

### Landing nav (`public/index.html`)
- Add a **Websites** link in the top nav (and one footer link) pointing to `/websites`. No other landing changes.

## Buy Flow (end to end)
1. Visitor opens `/websites`, clicks a package → brief form preselected.
2. Fills brief, clicks **Pay & start** → `POST /api/website-order`.
3. Server saves a `pending` order, creates a one-time Checkout session, returns its URL.
4. Browser redirects to Stripe Checkout; customer pays.
5. Stripe fires `checkout.session.completed` → webhook marks the order `paid`, emails operator + customer (once, via the pending→paid transition guard).
6. Stripe redirects the customer back to `/websites?ordered=1` (confirmation banner).

## Stripe Setup
- Create three one-time Prices (USD, amounts above) under a "Custom Website" product via the Stripe API during implementation.
- Paste the three price IDs into Railway as `STRIPE_PRICE_WEBSITE_STARTER`, `STRIPE_PRICE_WEBSITE_BUSINESS`, `STRIPE_PRICE_WEBSITE_PREMIUM`.
- No new webhook configuration: one-time `mode=payment` sessions emit `checkout.session.completed` on the **existing** `/api/stripe-webhook` endpoint.

## Testing
- `tests/website-orders.test.ts`: `createOrder` inserts a `pending` row with the correct `amount_cents` from `PACKAGES` and returns the id (mock `.insert().select().single()`); `markOrderPaid` returns the row when it transitions pending→paid and `null` when there's no pending match (idempotency).
- `tests/website-notify.test.ts`: `notifyWebsiteOrder` sends two emails (operator + customer); the operator email body contains the package label, the brief text, and reflects `wants_agent`; throws if a send errors. (Mock Resend like `booking-notify.test.ts`.)
- `tests/stripe.test.ts` (or extend existing): `createWebsiteCheckoutSession` calls Stripe with `mode:'payment'`, the env price id for the package, and `metadata.type==='website_order'` + `order_id` (mock the Stripe client).
- Endpoint validation (bad package / bad email / empty brief → 400) is covered by the module-level guards; mirror the existing `/api/book` approach (no new supertest harness). Full path verified manually on production.
- All existing tests stay green; signatures of existing functions are unchanged.

## Error Handling
- Validation failures → 400 with a clear message; server/Stripe failures → 500.
- Notification is best-effort (`.catch(log)` in the webhook) — a failed email never blocks marking the order paid or returning 200 to Stripe.
- Webhook idempotency: `markOrderPaid` only returns a row on the pending→paid transition, so duplicate webhook deliveries don't re-email.
- Unknown `metadata.type` on a session → falls through to existing subscription handling (unchanged behavior for Pro/Business upgrades).
- Missing package price env var → checkout creation throws → 500 (surfaced to the user as "Could not start checkout"); caught in tests by asserting the env price id is passed.

## Out of Scope (later)
- An "Orders" tab in the operator dashboard (v1: email + the Supabase row).
- Automated AI-agent provisioning / the previously-considered free month.
- Multi-currency, file/image uploads in the brief, discount codes.

## Environment
New env vars (Railway): `STRIPE_PRICE_WEBSITE_STARTER`, `STRIPE_PRICE_WEBSITE_BUSINESS`, `STRIPE_PRICE_WEBSITE_PREMIUM`, and optional `ORDERS_EMAIL` (defaults to the operator's email). Reuses existing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `WAITLIST_FROM`, `PUBLIC_URL`, Supabase keys.
