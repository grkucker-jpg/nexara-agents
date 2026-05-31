# Nexara — Business Tier ($99) — Design Spec
**Date:** 2026-05-30
**Status:** Approved
**Part of:** Polish sub-project 3 of 4 (1 ✅ lead-notify, 2 ✅ widget customization; remaining: website crawl)

## Overview

Add a third paid tier, **Business ($99/mo)**, on top of the existing Free/Pro billing. Business gets a much higher monthly reply limit and a clean widget (no "Powered by Nexara" badge). Multiple-bots-per-account is explicitly **out of scope** (a separate future project).

## Plans

| Plan | Price | Replies/mo | "Powered by Nexara" |
|------|-------|-----------|---------------------|
| free | $0 | 100 | shown |
| pro | $49/mo | 2,000 | shown |
| business | $99/mo | 10,000 | hidden |

Constants in `src/usage.ts`: `FREE_LIMIT=100`, `PRO_LIMIT=2000`, `BUSINESS_LIMIT=10000`.

## Backend Changes

`src/usage.ts`:
- Plan type widens to `'free' | 'pro' | 'business'`.
- Add `BUSINESS_LIMIT = 10000`.
- `checkLimit`: limit = business→10000, pro→2000, else 100.

`src/billing.ts`:
- `Subscription.plan` type widens to `'free' | 'pro' | 'business'`. (No other logic change; `setPlan` already takes arbitrary fields.)

`src/stripe.ts`:
- `createCheckoutSession(userId, plan, customerId?)` — new required `plan: 'pro' | 'business'` param. Picks the price: `STRIPE_PRICE_ID` for pro, `STRIPE_PRICE_ID_BUSINESS` for business. Sets metadata `{ user_id: userId, plan }`.

`src/server.ts`:
- `POST /api/checkout`: read `plan` from body; accept only `'pro'` or `'business'` (default `'pro'`); pass to `createCheckoutSession`.
- **Webhook** `checkout.session.completed`: read `metadata.plan` (default `'pro'`) and call `setPlan(userId, { plan, stripe_customer_id, stripe_subscription_id, status: 'active' })`.
- `GET /api/bot-style`: in addition to name/accent/header, compute `showBranding` = (owner's plan !== 'business') and include it in the response. Implementation: fetch the bot via `getBotById(botId)` (gives `user_id`), then `getSubscription(user_id)` for the plan; return `{ name, accentColor, headerText, showBranding }`. Never return knowledge/user_id.

`public/widget.js`:
- Only render the `#nx-powered` "⚡ Powered by Nexara" link when the fetched style's `showBranding !== false`. (When style fetch fails, default to showing it.)

`public/dashboard.html`:
- Plan card upgrade controls depend on current plan:
  - **free** → two buttons: "Upgrade to Pro — $49/mo" and "Upgrade to Business — $99/mo".
  - **pro** → "Upgrade to Business — $99/mo" + "Manage billing".
  - **business** → "Manage billing" only.
- The upgrade buttons POST `/api/checkout` with `{ plan: 'pro' | 'business' }`.

## Testing
- `src/usage.test.ts`: add a case — business plan → limit 10000, allowed under it.
- `src/stripe.test.ts`: `createCheckoutSession(user, 'business')` uses `STRIPE_PRICE_ID_BUSINESS` and sets `metadata.plan='business'`; `createCheckoutSession(user, 'pro')` uses `STRIPE_PRICE_ID`.
- Existing 55 tests remain green (the stripe test's existing calls get the new `plan` arg).

## Error Handling
- `/api/checkout` with an unknown plan → treat as `'pro'` (safe default), or 400 — pick: default to `'pro'`.
- Missing `STRIPE_PRICE_ID_BUSINESS` → Stripe call fails → existing 500 handling on /api/checkout.
- `/api/bot-style` plan lookup failure → default `showBranding: true` (never hide branding on error).

## Manual Setup (user, guided)
1. Stripe → Product catalog → add **"Nexara Business"**, recurring **$99/month** → copy the new **price ID**.
2. Add `STRIPE_PRICE_ID_BUSINESS=price_...` to `.env` and Railway, then redeploy.

## Out of Scope
- Multiple bots per account (separate future project).
- Plan switching via the Stripe portal syncing back (only cancellations sync; documented limitation).
- Annual billing.

## Environment
New: `STRIPE_PRICE_ID_BUSINESS`. Existing Stripe/Supabase/Groq vars unchanged.
