# Custom Website Storefront Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a single-package "Custom Website — $499" storefront where a visitor fills a brief, pays a one-time Stripe charge, and the operator + customer are emailed on payment.

**Architecture:** New `website-orders` module (Supabase CRUD) + `website-notify` module (Resend), a one-time Stripe Checkout helper, one public `POST /api/website-order` endpoint, a webhook branch keyed on `metadata.type === 'website_order'`, and a static `public/websites.html` storefront. Brief-first: order saved as `pending`, marked `paid` by the webhook (idempotent via a pending→paid transition guard).

**Tech Stack:** Node + TypeScript, Express, Supabase (service role), Stripe (one-time `mode:'payment'`), Resend, Vitest. Run everything from `C:\Users\jskuc\nexara-agents` (the project dir) so npx resolves the local toolchain.

---

## File Structure

- Create `src/website-orders.ts` — `WEBSITE_PRICE`, `WebsiteOrder`, `createOrder`, `attachSession`, `markOrderPaid`
- Create `src/website-notify.ts` — `notifyWebsiteOrder`
- Modify `src/stripe.ts` — add `createWebsiteCheckoutSession`
- Modify `src/server.ts` — add `POST /api/website-order`; add a `website_order` branch in the existing webhook
- Create `public/websites.html` — storefront + brief form
- Modify `public/index.html` — add a "Websites" nav link + a footer link
- Create `tests/website-orders.test.ts`, `tests/website-notify.test.ts`; extend `tests/stripe.test.ts`
- Manual (operator): run the SQL table; paste `STRIPE_PRICE_WEBSITE` (+ optional `ORDERS_EMAIL`) into Railway

---

### Task 1: `website-orders.ts` — price constant + `createOrder`

**Files:**
- Create: `src/website-orders.ts`
- Test: `tests/website-orders.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/website-orders.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockInsert = vi.fn()
const mockUpdate = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ from: () => ({ insert: mockInsert, update: mockUpdate }) }),
}))

import { createOrder, attachSession, markOrderPaid, WEBSITE_PRICE } from '../src/website-orders'

beforeEach(() => {
  vi.clearAllMocks()
  mockInsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { id: 'ord_1' }, error: null }) }) })
})

describe('createOrder', () => {
  it('inserts a pending order with the $499 amount and returns the id', async () => {
    const r = await createOrder({ customerName: 'Pat', customerEmail: 'pat@x.com', businessName: 'Pampered Paw', brief: 'A grooming site', wantsAgent: true })
    expect(r).toEqual({ id: 'ord_1' })
    expect(WEBSITE_PRICE.amountCents).toBe(49900)
    const row = mockInsert.mock.calls[0][0]
    expect(row).toMatchObject({ amount_cents: 49900, customer_name: 'Pat', customer_email: 'pat@x.com', business_name: 'Pampered Paw', brief: 'A grooming site', wants_agent: true })
  })

  it('stores null business_name when omitted', async () => {
    await createOrder({ customerName: 'Pat', customerEmail: 'pat@x.com', brief: 'site', wantsAgent: false })
    expect(mockInsert.mock.calls[0][0].business_name).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/website-orders.test.ts`
Expected: FAIL — cannot find module `../src/website-orders`.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/website-orders.ts
import { getSupabaseAdmin } from './supabase'

export const WEBSITE_PRICE = {
  label: 'Custom Website',
  amountCents: 49900,
  priceEnv: 'STRIPE_PRICE_WEBSITE',
} as const

export interface WebsiteOrder {
  id: string
  created_at: string
  amount_cents: number
  status: string
  customer_name: string
  customer_email: string
  business_name: string | null
  brief: string
  wants_agent: boolean
  stripe_session_id: string | null
}

export async function createOrder(input: {
  customerName: string
  customerEmail: string
  businessName?: string
  brief: string
  wantsAgent: boolean
}): Promise<{ id: string }> {
  const { data, error } = await getSupabaseAdmin()
    .from('website_orders')
    .insert({
      amount_cents: WEBSITE_PRICE.amountCents,
      customer_name: input.customerName,
      customer_email: input.customerEmail,
      business_name: input.businessName ?? null,
      brief: input.brief,
      wants_agent: input.wantsAgent,
    })
    .select('id')
    .single()
  if (error) throw new Error((error as { message?: string }).message ?? 'order insert failed')
  return { id: (data as { id: string }).id }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/website-orders.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/website-orders.ts tests/website-orders.test.ts
git commit -m "feat: website-orders createOrder + price constant"
```

---

### Task 2: `website-orders.ts` — `attachSession` + idempotent `markOrderPaid`

**Files:**
- Modify: `src/website-orders.ts`
- Test: `tests/website-orders.test.ts`

- [ ] **Step 1: Write the failing tests** (append inside the file)

```ts
describe('attachSession', () => {
  it('updates the order with the stripe session id', async () => {
    mockUpdate.mockReturnValue({ eq: () => Promise.resolve({ error: null }) })
    await attachSession('ord_1', 'cs_test_1')
    expect(mockUpdate.mock.calls[0][0]).toEqual({ stripe_session_id: 'cs_test_1' })
  })
})

describe('markOrderPaid', () => {
  it('returns the row when it transitions pending -> paid', async () => {
    const order = { id: 'ord_1', status: 'paid', customer_email: 'pat@x.com' }
    mockUpdate.mockReturnValue({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: order, error: null }) }) }) }) })
    const r = await markOrderPaid('cs_test_1')
    expect(r).toEqual(order)
    expect(mockUpdate.mock.calls[0][0]).toEqual({ status: 'paid' })
  })

  it('returns null when no pending order matches (idempotent re-delivery)', async () => {
    mockUpdate.mockReturnValue({ eq: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) })
    expect(await markOrderPaid('cs_test_1')).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/website-orders.test.ts`
Expected: FAIL — `attachSession`/`markOrderPaid` is not a function.

- [ ] **Step 3: Write minimal implementation** (append to `src/website-orders.ts`)

```ts
export async function attachSession(orderId: string, sessionId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('website_orders')
    .update({ stripe_session_id: sessionId })
    .eq('id', orderId)
  if (error) throw new Error((error as { message?: string }).message ?? 'attach session failed')
}

export async function markOrderPaid(sessionId: string): Promise<WebsiteOrder | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('website_orders')
    .update({ status: 'paid' })
    .eq('stripe_session_id', sessionId)
    .eq('status', 'pending')
    .select()
    .maybeSingle()
  if (error) throw new Error((error as { message?: string }).message ?? 'mark paid failed')
  return (data as WebsiteOrder | null) ?? null
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/website-orders.test.ts`
Expected: PASS (5 tests total).

- [ ] **Step 5: Commit**

```bash
git add src/website-orders.ts tests/website-orders.test.ts
git commit -m "feat: attachSession + idempotent markOrderPaid"
```

---

### Task 3: `website-notify.ts` — operator + customer emails

**Files:**
- Create: `src/website-notify.ts`
- Test: `tests/website-notify.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/website-notify.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { notifyWebsiteOrder } from '../src/website-notify'
import type { WebsiteOrder } from '../src/website-orders'

const ORDER: WebsiteOrder = {
  id: 'ord_1', created_at: '2026-05-31T00:00:00Z', amount_cents: 49900, status: 'paid',
  customer_name: 'Pat', customer_email: 'pat@x.com', business_name: 'Pampered Paw',
  brief: 'A grooming site\nwith booking', wants_agent: true, stripe_session_id: 'cs_1',
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.ORDERS_EMAIL = 'ops@nexara.com'
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('notifyWebsiteOrder', () => {
  it('emails the operator with the brief, price, and agent flag', async () => {
    await notifyWebsiteOrder(ORDER)
    const op = mockSend.mock.calls.find(c => c[0].to === 'ops@nexara.com')[0]
    expect(op.html).toContain('A grooming site')
    expect(op.html).toContain('$499')
    expect(op.html).toContain('Yes')
  })

  it('emails the customer a confirmation', async () => {
    await notifyWebsiteOrder(ORDER)
    const cust = mockSend.mock.calls.find(c => c[0].to === 'pat@x.com')[0]
    expect(cust.subject).toContain('confirmed')
  })

  it('throws if a send errors', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'fail' } })
    await expect(notifyWebsiteOrder(ORDER)).rejects.toThrow('fail')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/website-notify.test.ts`
Expected: FAIL — cannot find module `../src/website-notify`.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/website-notify.ts
import { Resend } from 'resend'
import 'dotenv/config'
import type { WebsiteOrder } from './website-orders'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function operatorEmail(): string {
  return process.env.ORDERS_EMAIL ?? 'grkucker@gmail.com'
}

export async function notifyWebsiteOrder(order: WebsiteOrder): Promise<void> {
  const resend = new Resend(process.env.RESEND_API_KEY)
  const price = '$' + Math.round(order.amount_cents / 100)

  let r = await resend.emails.send({
    from: FROM,
    to: operatorEmail(),
    subject: `New website order — ${order.customer_name} (${price})`,
    html: `<p>New Custom Website order:</p>`
      + `<p><strong>${order.customer_name}</strong> (${order.customer_email})</p>`
      + `<p><strong>Business:</strong> ${order.business_name || '(none)'}</p>`
      + `<p><strong>Paid:</strong> ${price}</p>`
      + `<p><strong>Wants AI agent:</strong> ${order.wants_agent ? 'Yes — set up Pro after launch' : 'No'}</p>`
      + `<p><strong>Brief:</strong></p><p>${order.brief.replace(/\n/g, '<br>')}</p>`,
  })
  if (r.error) throw new Error(r.error.message)

  r = await resend.emails.send({
    from: FROM,
    to: order.customer_email,
    subject: `Your Custom Website order is confirmed`,
    html: `<p>Hi ${order.customer_name},</p>`
      + `<p>Thanks — your payment of ${price} was received and your Custom Website is booked.</p>`
      + `<p>I'll be in touch shortly to kick off your project.</p>`
      + (order.wants_agent ? `<p>You also asked about the AI support agent — I'll set that up once your site is live.</p>` : ``)
      + `<p>— Nexara</p>`,
  })
  if (r.error) throw new Error(r.error.message)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/website-notify.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/website-notify.ts tests/website-notify.test.ts
git commit -m "feat: website order notification emails"
```

---

### Task 4: `stripe.ts` — one-time checkout session

**Files:**
- Modify: `src/stripe.ts`
- Test: `tests/stripe.test.ts:28` (add a describe block)

- [ ] **Step 1: Write the failing test** (append a new describe to `tests/stripe.test.ts`; also set the env in the existing `beforeEach`)

In the existing `beforeEach`, add:
```ts
  process.env.STRIPE_PRICE_WEBSITE = 'price_web'
```
Add the import on line 26:
```ts
import { createCheckoutSession, createPortalSession, verifyWebhook, createWebsiteCheckoutSession } from '../src/stripe'
```
Append:
```ts
describe('createWebsiteCheckoutSession', () => {
  it('creates a one-time payment session with website metadata', async () => {
    mockCheckoutCreate.mockResolvedValueOnce({ id: 'cs_web_1', url: 'https://checkout/web' })
    const r = await createWebsiteCheckoutSession('ord_1', 'pat@x.com')
    expect(r).toEqual({ url: 'https://checkout/web', sessionId: 'cs_web_1' })
    const arg = mockCheckoutCreate.mock.calls[0][0]
    expect(arg.mode).toBe('payment')
    expect(arg.line_items[0]).toEqual({ price: 'price_web', quantity: 1 })
    expect(arg.customer_email).toBe('pat@x.com')
    expect(arg.metadata).toEqual({ type: 'website_order', order_id: 'ord_1' })
    expect(arg.success_url).toContain('/websites?ordered=1')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/stripe.test.ts`
Expected: FAIL — `createWebsiteCheckoutSession` is not exported.

- [ ] **Step 3: Write minimal implementation** (append to `src/stripe.ts`)

```ts
export async function createWebsiteCheckoutSession(
  orderId: string,
  customerEmail: string
): Promise<{ url: string; sessionId: string }> {
  const session = await client().checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: process.env.STRIPE_PRICE_WEBSITE ?? '', quantity: 1 }],
    customer_email: customerEmail,
    metadata: { type: 'website_order', order_id: orderId },
    success_url: `${baseUrl()}/websites?ordered=1`,
    cancel_url: `${baseUrl()}/websites`,
  })
  return { url: session.url ?? '', sessionId: session.id }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/stripe.test.ts`
Expected: PASS (existing + 1 new).

- [ ] **Step 5: Commit**

```bash
git add src/stripe.ts tests/stripe.test.ts
git commit -m "feat: one-time website checkout session"
```

---

### Task 5: `server.ts` — `POST /api/website-order`

**Files:**
- Modify: `src/server.ts` (imports near line 18; add route after the existing `/api/book` block, before any 404/listen)

- [ ] **Step 1: Add imports** (extend the existing scheduling import area near line 18)

```ts
import { createOrder, attachSession } from './website-orders'
```
And on the existing `./stripe` import (line 13), add `createWebsiteCheckoutSession`:
```ts
import { createCheckoutSession, createPortalSession, verifyWebhook, createWebsiteCheckoutSession } from './stripe'
```
(`markOrderPaid` and `notifyWebsiteOrder` are imported in Task 6, where they're first used.)

- [ ] **Step 2: Add the endpoint** (place after the `/api/book` handler)

```ts
// Public: order a custom website (brief-first, then Stripe one-time checkout)
app.post('/api/website-order', async (req, res) => {
  const { name, email, business, brief, wantsAgent } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (typeof name !== 'string' || !name.trim() || !emailOk || typeof brief !== 'string' || !brief.trim()) {
    return res.status(400).json({ error: 'Name, a valid email, and a project brief are required' })
  }
  try {
    const { id } = await createOrder({
      customerName: name.trim(),
      customerEmail: email,
      businessName: typeof business === 'string' && business.trim() ? business.trim() : undefined,
      brief: brief.trim(),
      wantsAgent: wantsAgent === true,
    })
    const { url, sessionId } = await createWebsiteCheckoutSession(id, email)
    await attachSession(id, sessionId)
    res.json({ url })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not start checkout' })
  }
})
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no output (clean) — `createOrder`, `attachSession`, and `createWebsiteCheckoutSession` are all used by the new endpoint.

- [ ] **Step 4: Commit**

```bash
git add src/server.ts
git commit -m "feat: POST /api/website-order endpoint"
```

---

### Task 6: `server.ts` — webhook branch for website orders

**Files:**
- Modify: `src/server.ts` (imports + the `checkout.session.completed` block at lines 36-46)

- [ ] **Step 1: Add the webhook's imports** (these are first used here)

```ts
import { markOrderPaid } from './website-orders'   // or add markOrderPaid to the Task-5 website-orders import
import { notifyWebsiteOrder } from './website-notify'
```

- [ ] **Step 2: Replace the `checkout.session.completed` block**

Replace:
```ts
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object as { client_reference_id?: string; customer?: string; subscription?: string; metadata?: { plan?: string } }
      if (s.client_reference_id) {
        const paidPlan = s.metadata?.plan === 'business' ? 'business' : 'pro'
        await setPlan(s.client_reference_id, {
          plan: paidPlan,
          stripe_customer_id: s.customer ?? null,
          stripe_subscription_id: s.subscription ?? null,
          status: 'active',
        })
      }
    } else if (event.type === 'customer.subscription.deleted') {
```
With:
```ts
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object as { id?: string; client_reference_id?: string; customer?: string; subscription?: string; metadata?: { plan?: string; type?: string; order_id?: string } }
      if (s.metadata?.type === 'website_order') {
        const order = await markOrderPaid(s.id ?? '')
        if (order) notifyWebsiteOrder(order).catch(e => console.error('[website-notify] failed:', e))
      } else if (s.client_reference_id) {
        const paidPlan = s.metadata?.plan === 'business' ? 'business' : 'pro'
        await setPlan(s.client_reference_id, {
          plan: paidPlan,
          stripe_customer_id: s.customer ?? null,
          stripe_subscription_id: s.subscription ?? null,
          status: 'active',
        })
      }
    } else if (event.type === 'customer.subscription.deleted') {
```

- [ ] **Step 3: Typecheck + full test suite**

Run: `npx tsc --noEmit && npx vitest run`
Expected: tsc clean; all tests pass (existing 95 + new website-orders/notify/stripe tests).

- [ ] **Step 4: Commit**

```bash
git add src/server.ts
git commit -m "feat: webhook marks website orders paid + notifies"
```

---

### Task 7: `public/websites.html` — storefront + brief form

**Files:**
- Create: `public/websites.html`

- [ ] **Step 1: Create the page** (matches index.html tokens: Inter, `#060612` bg, `gradient-text`, `glass`, `btn-primary`, `nav-blur`, `pricing-popular`)

```html
<!DOCTYPE html>
<html lang="en" class="scroll-smooth">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Custom Websites — Nexara</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    * { font-family: 'Inter', sans-serif; }
    body { background-color: #060612; color: #E2E8F0; overflow-x: hidden; }
    .gradient-text { background: linear-gradient(135deg,#A78BFA 0%,#60A5FA 45%,#34D399 100%); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
    .glass { background: rgba(255,255,255,0.04); backdrop-filter: blur(12px); border:1px solid rgba(255,255,255,0.08); }
    .btn-primary { background: linear-gradient(135deg,#7C3AED,#4F46E5); box-shadow:0 0 24px rgba(124,58,237,0.35); transition:all .2s ease; }
    .btn-primary:hover { box-shadow:0 0 40px rgba(124,58,237,0.55); transform: translateY(-1px); }
    .nav-blur { background: rgba(6,6,18,0.85); backdrop-filter: blur(20px); border-bottom:1px solid rgba(255,255,255,0.05); }
    .pricing-popular { background: linear-gradient(135deg,rgba(124,58,237,0.14),rgba(79,70,229,0.08)); border:1px solid rgba(167,139,250,0.35); box-shadow:0 0 48px rgba(124,58,237,0.12); }
    .field { width:100%; background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.1); border-radius:10px; padding:11px 14px; color:#E2E8F0; font-size:14px; }
    .field:focus { outline:none; border-color:rgba(167,139,250,.5); }
    label.lbl { display:block; font-size:13px; color:#CBD5E1; margin:14px 0 6px; }
  </style>
</head>
<body class="antialiased">
<nav class="nav-blur fixed top-0 left-0 right-0 z-50">
  <div class="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
    <a href="/" class="flex items-center gap-2.5">
      <div class="w-8 h-8 rounded-lg btn-primary flex items-center justify-center">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" fill="white"/></svg>
      </div>
      <span class="font-extrabold text-lg text-white tracking-tight">Nexara</span>
    </a>
    <a href="/login" class="btn-primary text-sm text-white font-semibold px-5 py-2.5 rounded-lg">Sign in</a>
  </div>
</nav>

<section class="max-w-3xl mx-auto px-6 pt-36 pb-10 text-center">
  <span class="text-xs font-medium text-violet-400 uppercase tracking-widest">Custom Websites</span>
  <h1 class="text-4xl md:text-5xl font-black text-white mt-4 leading-tight">A custom website, <span class="gradient-text">built for you</span> — with optional AI built in.</h1>
  <p class="text-slate-400 mt-5 text-lg">Tell me what you need, pay once, and I'll hand-build a fast, modern site for your business.</p>
</section>

<section class="max-w-md mx-auto px-6 pb-4">
  <div class="pricing-popular rounded-2xl p-8">
    <h2 class="text-lg font-bold text-white">Custom Website</h2>
    <div class="my-3"><span class="text-4xl font-black text-white">$499</span><span class="text-slate-400 text-sm"> one-time</span></div>
    <ul class="text-sm text-slate-300 space-y-2 mb-6">
      <li>• 1–3 pages, designed to your brand</li>
      <li>• Mobile-friendly, fast-loading</li>
      <li>• Contact form</li>
      <li>• Basic SEO (titles, meta, sitemap)</li>
      <li>• Optional: AI support agent — $49/mo</li>
    </ul>
    <a href="#brief" class="block text-center btn-primary text-white font-semibold px-6 py-3 rounded-xl text-sm">Get started</a>
  </div>
</section>

<section id="brief" class="max-w-md mx-auto px-6 py-10">
  <div class="glass rounded-2xl p-8">
    <h2 class="text-lg font-bold text-white mb-1">Your project brief</h2>
    <p class="text-slate-400 text-sm">Pay after you submit. I'll email you to start.</p>
    <label class="lbl" for="w-name">Your name</label>
    <input id="w-name" class="field" type="text" placeholder="Jane Doe" />
    <label class="lbl" for="w-email">Email</label>
    <input id="w-email" class="field" type="email" placeholder="you@business.com" />
    <label class="lbl" for="w-business">Business name (optional)</label>
    <input id="w-business" class="field" type="text" placeholder="Pampered Paw" />
    <label class="lbl" for="w-brief">What do you want?</label>
    <textarea id="w-brief" class="field" rows="5" placeholder="Pages you need, style/colors, sites you like, anything else…"></textarea>
    <label style="display:flex;align-items:center;gap:8px;margin-top:14px;font-size:14px;color:#CBD5E1">
      <input type="checkbox" id="w-agent" style="width:auto;margin:0" /> Add an AI support agent — $49/mo (set up after launch)
    </label>
    <button id="w-submit" class="btn-primary text-white font-semibold w-full px-6 py-3 rounded-xl text-sm mt-6">Pay $499 &amp; start</button>
    <p id="w-status" class="text-sm mt-3"></p>
  </div>
</section>

<script>
  (function () {
    var params = new URLSearchParams(location.search)
    var status = document.getElementById('w-status')
    if (params.get('ordered') === '1') { status.style.color = '#34D399'; status.textContent = 'Payment received — check your email. I\'ll be in touch shortly!' }
    document.getElementById('w-submit').addEventListener('click', async function () {
      var btn = document.getElementById('w-submit')
      var body = {
        name: document.getElementById('w-name').value.trim(),
        email: document.getElementById('w-email').value.trim(),
        business: document.getElementById('w-business').value.trim(),
        brief: document.getElementById('w-brief').value.trim(),
        wantsAgent: document.getElementById('w-agent').checked,
      }
      if (!body.name || !body.email || !body.brief) { status.style.color = '#F87171'; status.textContent = 'Please fill your name, email, and what you want.'; return }
      btn.disabled = true; status.style.color = '#CBD5E1'; status.textContent = 'Starting checkout…'
      try {
        var res = await fetch('/api/website-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        var d = await res.json()
        if (res.ok && d.url) { window.location = d.url }
        else { status.style.color = '#F87171'; status.textContent = d.error || 'Something went wrong.'; btn.disabled = false }
      } catch (e) { status.style.color = '#F87171'; status.textContent = 'Network error.'; btn.disabled = false }
    })
  })()
</script>
</body>
</html>
```

- [ ] **Step 2: Verify it serves locally (optional, if running a local server)** — otherwise confirmed on deploy in Task 9.

Run: `npx tsc --noEmit`
Expected: clean (HTML change doesn't affect tsc; this just confirms nothing else broke).

- [ ] **Step 3: Commit**

```bash
git add public/websites.html
git commit -m "feat: custom website storefront page"
```

---

### Task 8: `index.html` — nav + footer links to /websites

**Files:**
- Modify: `public/index.html:130` (nav) and the footer Product list (near line 617)

- [ ] **Step 1: Add the nav link** — after the Pricing link (line 129), insert:

```html
      <a href="/websites"     class="text-sm text-slate-400 hover:text-white transition-colors cursor-pointer">Websites</a>
```

- [ ] **Step 2: Add a footer link** — in the Product `<ul>` (near line 617), add a list item:

```html
          <li><a href="/websites" class="text-slate-500 text-sm hover:text-slate-300 transition-colors cursor-pointer">Custom websites</a></li>
```

- [ ] **Step 3: Commit**

```bash
git add public/index.html
git commit -m "feat: link Custom Websites from landing nav + footer"
```

---

### Task 9: Stripe price, manual setup, deploy & verify

**Files:** none (operational)

- [ ] **Step 1: Create the one-time Stripe price** (run from the project dir; uses local `STRIPE_SECRET_KEY` in `.env`)

```bash
node -e "require('dotenv').config(); const S=require('stripe')(process.env.STRIPE_SECRET_KEY); S.products.create({name:'Custom Website'}).then(p=>S.prices.create({product:p.id,unit_amount:49900,currency:'usd'})).then(pr=>console.log('STRIPE_PRICE_WEBSITE=',pr.id)).catch(e=>console.error(e.message))"
```
Expected: prints `STRIPE_PRICE_WEBSITE= price_...`. Record that id.

- [ ] **Step 2: Hand the operator the manual steps**

Tell the user to, in Supabase SQL editor, run:
```sql
create table if not exists public.website_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  amount_cents integer not null,
  status text not null default 'pending',
  customer_name text not null,
  customer_email text not null,
  business_name text,
  brief text not null,
  wants_agent boolean not null default false,
  stripe_session_id text
);
alter table public.website_orders enable row level security;
```
And in Railway → Variables, add `STRIPE_PRICE_WEBSITE=price_...` (from Step 1) and optionally `ORDERS_EMAIL=<your email>`, then Deploy.

- [ ] **Step 3: Push (triggers Railway auto-deploy)**

```bash
git push origin master
```

- [ ] **Step 4: Verify on production** (after ~2-3 min)

- Poll `https://nexara-agents-production.up.railway.app/websites` until it contains `Custom Website`.
- Confirm the landing nav shows the "Websites" link.
- (Manual, with Stripe test card 4242…) submit the brief → reach Stripe Checkout → pay → land on `/websites?ordered=1` → confirm operator + customer emails arrive and the `website_orders` row flips to `paid`.

---

## Notes for the Implementer
- Run all `npx` commands from `C:\Users\jskuc\nexara-agents` so the **local** vitest/typescript are used (running from the parent dir grabs a global vitest v4 that breaks the Resend mock and has no local tsc).
- Do not introduce a top-level `let supabase` in any inline page script — it collides with the Supabase CDN global. `websites.html` needs no Supabase client at all.
- Notification is fire-and-forget in the webhook; a failed email must never stop the order being marked paid or the 200 to Stripe.
