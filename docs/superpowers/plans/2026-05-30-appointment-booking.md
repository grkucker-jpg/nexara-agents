# Nexara Appointment Booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Nexara-native appointment booking — owners set recurring availability in the dashboard, the widget shows a "Book appointment" slot picker, visitors book, and both parties get confirmation emails.

**Architecture:** Two Supabase tables (`availability`, `bookings`). A `scheduling` module computes open slots (luxon, timezone-correct) and creates bookings race-safely via a UNIQUE constraint. A `booking-notify` module emails both parties (Resend). Public CORS endpoints `/api/slots` + `/api/book` drive a structured widget booking flow (no LLM tool-calling). Owner endpoints manage availability + view bookings.

**Tech Stack:** Node + TypeScript, Express, Supabase, luxon, Resend, Groq (unchanged), Vitest.

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/scheduling.ts` | availability get/upsert, slot generation, booking creation |
| `src/booking-notify.ts` | visitor + owner confirmation emails |
| `src/server.ts` | (modify) slots/book public endpoints, availability/bookings owner endpoints, bot-style bookingEnabled |
| `public/widget.js` | (modify) "Book appointment" button + slot picker + confirm form |
| `public/dashboard.html` | (modify) Appointments card: availability settings + upcoming bookings |
| `tests/scheduling.test.ts` | slot logic + booking creation |
| `tests/booking-notify.test.ts` | confirmation emails |

---

## Task 1: Create tables (MANUAL — user does this)

- [ ] **Step 1: Run the SQL**

Supabase → SQL Editor → run:
```sql
create table public.availability (
  bot_id uuid primary key references public.bots(id) on delete cascade,
  enabled boolean not null default false,
  timezone text not null default 'America/New_York',
  days jsonb not null default '[1,2,3,4,5]'::jsonb,
  open_time text not null default '09:00',
  close_time text not null default '17:00',
  slot_minutes int not null default 30,
  window_days int not null default 30,
  updated_at timestamptz not null default now()
);
alter table public.availability enable row level security;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  bot_id uuid not null references public.bots(id) on delete cascade,
  slot_start timestamptz not null,
  visitor_name text not null,
  visitor_email text not null,
  note text not null default '',
  status text not null default 'booked',
  created_at timestamptz not null default now(),
  unique (bot_id, slot_start)
);
alter table public.bookings enable row level security;
create index bookings_bot_slot_idx on public.bookings (bot_id, slot_start);
```
Expected: "Success. No rows returned." Signal the controller when done.

---

## Task 2: Install luxon

**Files:** `package.json` (via npm)

- [ ] **Step 1: Install**

```bash
cd C:\Users\jskuc\nexara-agents
npm install luxon
npm install -D @types/luxon
```
Expected: added to dependencies / devDependencies, no errors.

- [ ] **Step 2: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add luxon for timezone-correct scheduling"
```

---

## Task 3: Scheduling module — availability get/upsert

**Files:**
- Create: `src/scheduling.ts`
- Create: `tests/scheduling.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/scheduling.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockSingle = vi.fn()
const mockEq = vi.fn()
const mockSelect = vi.fn()
const mockUpsert = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: mockSelect, upsert: mockUpsert }),
  }),
}))

import { getAvailability, upsertAvailability } from '../src/scheduling'

beforeEach(() => {
  vi.clearAllMocks()
  mockSingle.mockResolvedValue({ data: { enabled: true, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '17:00', slot_minutes: 30, window_days: 30 }, error: null })
  mockEq.mockReturnValue({ single: mockSingle })
  mockSelect.mockReturnValue({ eq: mockEq })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { enabled: true }, error: null }) }) })
})

describe('getAvailability', () => {
  it('returns the row for the bot', async () => {
    const a = await getAvailability('bot-1')
    expect(mockEq).toHaveBeenCalledWith('bot_id', 'bot-1')
    expect(a?.enabled).toBe(true)
    expect(a?.slot_minutes).toBe(30)
  })
  it('returns null when no row exists', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { code: 'PGRST116' } })
    expect(await getAvailability('bot-1')).toBeNull()
  })
})

describe('upsertAvailability', () => {
  it('upserts on bot_id', async () => {
    await upsertAvailability('bot-1', { enabled: true, timezone: 'UTC', days: [1], open_time: '08:00', close_time: '12:00', slot_minutes: 60, window_days: 14 })
    const arg = mockUpsert.mock.calls[0]
    expect(arg[0]).toMatchObject({ bot_id: 'bot-1', enabled: true, timezone: 'UTC', slot_minutes: 60 })
    expect(arg[1]).toEqual({ onConflict: 'bot_id' })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
npm test -- tests/scheduling.test.ts
```
Expected: FAIL — `Cannot find module '../src/scheduling'`

- [ ] **Step 3: Implement (availability portion)**

Create `src/scheduling.ts`:
```ts
import { getSupabaseAdmin } from './supabase'
import { DateTime } from 'luxon'

export interface Availability {
  enabled: boolean
  timezone: string
  days: number[]
  open_time: string
  close_time: string
  slot_minutes: number
  window_days: number
}

export interface Slot {
  start: string // UTC ISO
  label: string // formatted in the business timezone
}

const COLS = 'enabled, timezone, days, open_time, close_time, slot_minutes, window_days'

export async function getAvailability(botId: string): Promise<Availability | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('availability')
    .select(COLS)
    .eq('bot_id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as Availability
}

export async function upsertAvailability(botId: string, a: Availability): Promise<Availability> {
  const { data, error } = await getSupabaseAdmin()
    .from('availability')
    .upsert(
      {
        bot_id: botId,
        enabled: a.enabled,
        timezone: a.timezone,
        days: a.days,
        open_time: a.open_time,
        close_time: a.close_time,
        slot_minutes: a.slot_minutes,
        window_days: a.window_days,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'bot_id' }
    )
    .select(COLS)
    .single()
  if (error) throw new Error(error.message)
  return data as Availability
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/scheduling.test.ts
```
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/scheduling.ts tests/scheduling.test.ts
git commit -m "feat: scheduling — availability get/upsert"
```

---

## Task 4: Scheduling module — slot generation

**Files:**
- Modify: `src/scheduling.ts`
- Modify: `tests/scheduling.test.ts`

- [ ] **Step 1: Add failing tests for getAvailableSlots**

In `tests/scheduling.test.ts`, the supabase mock currently only supports `select().eq().single()` and `upsert()`. Slot generation needs to (a) load availability via `select().eq().single()` and (b) load bookings via `select().eq().gte()` returning a list. Replace the whole `vi.mock('../src/supabase', ...)` block and `beforeEach` with this richer mock, and add the new describe block. Full replacement of the top of the file (keep the existing getAvailability/upsertAvailability describe blocks below it unchanged):

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// availability: from('availability').select().eq().single()
// bookings:     from('bookings').select().eq().gte()  -> resolves to a list
const mockAvailSingle = vi.fn()
const mockBookingsResult = vi.fn()
const mockUpsert = vi.fn()

vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'availability') {
        return {
          select: () => ({ eq: () => ({ single: mockAvailSingle }) }),
          upsert: mockUpsert,
        }
      }
      // bookings
      return {
        select: () => ({ eq: () => ({ gte: () => mockBookingsResult() }) }),
        insert: mockInsert,
      }
    },
  }),
}))

const mockInsert = vi.fn()

import { getAvailability, upsertAvailability, getAvailableSlots, createBooking } from '../src/scheduling'

const AVAIL = { enabled: true, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '11:00', slot_minutes: 30, window_days: 7 }

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  // Fixed "now": Monday 2026-06-01 08:00 America/New_York = 12:00 UTC
  vi.setSystemTime(new Date('2026-06-01T12:00:00Z'))
  mockAvailSingle.mockResolvedValue({ data: { ...AVAIL }, error: null })
  mockBookingsResult.mockResolvedValue({ data: [], error: null })
  mockUpsert.mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: { enabled: true }, error: null }) }) })
  mockInsert.mockResolvedValue({ error: null })
})

afterEach(() => { vi.useRealTimers() })
```

Then add these describe blocks (after the existing ones):
```ts
describe('getAvailableSlots', () => {
  it('returns disabled when availability is off', async () => {
    mockAvailSingle.mockResolvedValueOnce({ data: { ...AVAIL, enabled: false }, error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.enabled).toBe(false)
    expect(r.slots).toEqual([])
  })

  it('generates slots on open weekdays within hours, stepped by slot_minutes', async () => {
    const r = await getAvailableSlots('bot-1')
    expect(r.enabled).toBe(true)
    // 09:00-11:00 with 30min = 09:00, 09:30, 10:00, 10:30 (each must end <= 11:00) = 4 slots/day
    // First generated slot of the first open day should be 09:00 ET. Just assert we got slots and they are ISO.
    expect(r.slots.length).toBeGreaterThan(0)
    expect(r.slots[0].start).toMatch(/\d{4}-\d{2}-\d{2}T/)
    expect(typeof r.slots[0].label).toBe('string')
  })

  it('excludes already-booked slots', async () => {
    const all = await getAvailableSlots('bot-1')
    const firstStart = all.slots[0].start
    mockBookingsResult.mockResolvedValueOnce({ data: [{ slot_start: firstStart }], error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.slots.find(s => s.start === firstStart)).toBeUndefined()
  })

  it('returns no slots when there are no open weekdays in range', async () => {
    mockAvailSingle.mockResolvedValueOnce({ data: { ...AVAIL, days: [] }, error: null })
    const r = await getAvailableSlots('bot-1')
    expect(r.slots).toEqual([])
  })
})

describe('createBooking', () => {
  it('books a valid open slot', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    const start = slots[0].start
    const r = await createBooking('bot-1', start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ ok: true })
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ bot_id: 'bot-1', slot_start: start, visitor_name: 'Jo', visitor_email: 'jo@x.com' }))
  })

  it('rejects a time that is not an available slot', async () => {
    const r = await createBooking('bot-1', '2000-01-01T00:00:00.000Z', 'Jo', 'jo@x.com', '')
    expect('error' in r).toBe(true)
  })

  it('returns a friendly error on unique violation (slot just taken)', async () => {
    const { slots } = await getAvailableSlots('bot-1')
    mockInsert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } })
    const r = await createBooking('bot-1', slots[0].start, 'Jo', 'jo@x.com', '')
    expect(r).toEqual({ error: 'That slot was just taken — please pick another.' })
  })
})
```

- [ ] **Step 2: Run to verify the new tests fail**

```bash
npm test -- tests/scheduling.test.ts
```
Expected: FAIL — `getAvailableSlots`/`createBooking` not exported.

- [ ] **Step 3: Implement slot generation + booking in `src/scheduling.ts`**

Append to `src/scheduling.ts`:
```ts
const MAX_SLOTS = 60

function timeParts(hhmm: string): { hour: number; minute: number } {
  const [h, m] = hhmm.split(':').map(Number)
  return { hour: h, minute: m }
}

export async function getAvailableSlots(
  botId: string
): Promise<{ enabled: boolean; timezone: string; slots: Slot[] }> {
  const avail = await getAvailability(botId)
  if (!avail || !avail.enabled) return { enabled: false, timezone: avail?.timezone ?? '', slots: [] }

  const zone = avail.timezone
  const open = timeParts(avail.open_time)
  const close = timeParts(avail.close_time)
  const now = DateTime.now().setZone(zone)
  const closeMinutes = close.hour * 60 + close.minute

  // booked instants (as UTC ISO strings) for fast lookup
  const { data: bookedRows, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('slot_start')
    .eq('bot_id', botId)
    .gte('slot_start', DateTime.now().toUTC().toISO())
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  const booked = new Set(
    (bookedRows ?? []).map((r: { slot_start: string }) => DateTime.fromISO(r.slot_start, { zone: 'utc' }).toUTC().toISO())
  )

  const slots: Slot[] = []
  for (let d = 0; d < avail.window_days && slots.length < MAX_SLOTS; d++) {
    const day = now.plus({ days: d })
    if (!avail.days.includes(day.weekday)) continue // luxon weekday: 1=Mon..7=Sun
    let minutes = open.hour * 60 + open.minute
    while (minutes + avail.slot_minutes <= closeMinutes && slots.length < MAX_SLOTS) {
      const slotLocal = day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0, millisecond: 0 })
      const slotUtc = slotLocal.toUTC()
      const iso = slotUtc.toISO()
      minutes += avail.slot_minutes
      if (!iso) continue
      if (slotUtc <= DateTime.now().toUTC()) continue // past
      if (booked.has(iso)) continue
      slots.push({ start: iso, label: slotLocal.toFormat("ccc, LLL d · h:mm a") })
    }
  }
  return { enabled: true, timezone: zone, slots }
}

export async function createBooking(
  botId: string,
  startISO: string,
  name: string,
  email: string,
  note: string
): Promise<{ ok: true } | { error: string }> {
  const when = DateTime.fromISO(startISO, { zone: 'utc' })
  if (!when.isValid) return { error: 'That time isn’t available.' }

  // Re-validate the slot is currently offered.
  const { slots } = await getAvailableSlots(botId)
  const match = slots.find(s => s.start === when.toUTC().toISO())
  if (!match) return { error: 'That time isn’t available.' }

  const { error } = await getSupabaseAdmin()
    .from('bookings')
    .insert({ bot_id: botId, slot_start: when.toUTC().toISO(), visitor_name: name, visitor_email: email, note })
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      return { error: 'That slot was just taken — please pick another.' }
    }
    throw new Error((error as { message?: string }).message ?? 'booking failed')
  }
  return { ok: true }
}

export interface BookingRow {
  id: string; slot_start: string; visitor_name: string; visitor_email: string; note: string
}

export async function getBookings(botId: string): Promise<BookingRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('id, slot_start, visitor_name, visitor_email, note')
    .eq('bot_id', botId)
    .eq('status', 'booked')
    .gte('slot_start', new Date().toISOString())
    .order('slot_start', { ascending: true })
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  return (data ?? []) as BookingRow[]
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/scheduling.test.ts
```
Expected: PASS (all scheduling tests). If the "excludes already-booked" test is flaky due to ISO formatting, ensure both sides use `DateTime...toUTC().toISO()` (they do).

- [ ] **Step 5: Commit**

```bash
git add src/scheduling.ts tests/scheduling.test.ts
git commit -m "feat: scheduling — slot generation + race-safe booking"
```

---

## Task 5: Booking confirmation emails

**Files:**
- Create: `src/booking-notify.ts`
- Create: `tests/booking-notify.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/booking-notify.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUserById = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ auth: { admin: { getUserById: mockGetUserById } } }),
}))
const mockGetBotById = vi.fn()
vi.mock('../src/bots', () => ({ getBotById: (...a: unknown[]) => mockGetBotById(...a) }))

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { notifyBooking } from '../src/booking-notify'

beforeEach(() => {
  vi.clearAllMocks()
  mockGetBotById.mockResolvedValue({ id: 'bot-1', name: 'Acme', user_id: 'user-1' })
  mockGetUserById.mockResolvedValue({ data: { user: { email: 'owner@biz.com' } }, error: null })
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('notifyBooking', () => {
  it('emails the visitor and the owner', async () => {
    await notifyBooking('bot-1', 'Tue, Jun 2 · 9:00 AM', 'visitor@x.com', 'Pat', 'note')
    const recipients = mockSend.mock.calls.map(c => c[0].to)
    expect(recipients).toContain('visitor@x.com')
    expect(recipients).toContain('owner@biz.com')
  })

  it('throws if a send errors', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'fail' } })
    await expect(notifyBooking('bot-1', 'X', 'v@x.com', 'P', '')).rejects.toThrow('fail')
  })
})
```

- [ ] **Step 2: Run to verify it fails**

```bash
npm test -- tests/booking-notify.test.ts
```
Expected: FAIL — `Cannot find module '../src/booking-notify'`

- [ ] **Step 3: Implement**

Create `src/booking-notify.ts`:
```ts
import { Resend } from 'resend'
import 'dotenv/config'
import { getSupabaseAdmin } from './supabase'
import { getBotById } from './bots'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function baseUrl(): string {
  return process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
}

export async function notifyBooking(
  botId: string,
  whenLabel: string,
  visitorEmail: string,
  visitorName: string,
  note: string
): Promise<void> {
  const bot = await getBotById(botId)
  const bizName = bot?.name ?? 'the team'
  const resend = new Resend(process.env.RESEND_API_KEY)

  // Visitor confirmation
  let r = await resend.emails.send({
    from: FROM,
    to: visitorEmail,
    subject: `Your appointment with ${bizName} is confirmed`,
    html: `<p>Hi ${visitorName},</p><p>Your appointment with <strong>${bizName}</strong> is confirmed for:</p><p><strong>${whenLabel}</strong></p><p>See you then!</p>`,
  })
  if (r.error) throw new Error(r.error.message)

  // Owner notification
  if (bot?.user_id) {
    const { data } = await getSupabaseAdmin().auth.admin.getUserById(bot.user_id)
    const ownerEmail = data?.user?.email
    if (ownerEmail) {
      r = await resend.emails.send({
        from: FROM,
        to: ownerEmail,
        subject: `New booking: ${visitorName} — ${whenLabel}`,
        html: `<p>New appointment booked via your Nexara bot:</p><p><strong>${visitorName}</strong> (${visitorEmail})</p><p><strong>When:</strong> ${whenLabel}</p><p><strong>Note:</strong> ${note || '(none)'}</p><p><a href="${baseUrl()}/dashboard">View in your dashboard →</a></p>`,
      })
      if (r.error) throw new Error(r.error.message)
    }
  }
}
```

- [ ] **Step 4: Run to verify it passes**

```bash
npm test -- tests/booking-notify.test.ts
```
Expected: PASS (2 tests)

- [ ] **Step 5: Commit**

```bash
git add src/booking-notify.ts tests/booking-notify.test.ts
git commit -m "feat: booking confirmation emails (visitor + owner)"
```

---

## Task 6: Server endpoints

**Files:**
- Modify: `src/server.ts`

- [ ] **Step 1: Add imports**

In `src/server.ts`, find:
```ts
import { crawlSite } from './crawl'
```
Add after it:
```ts
import { getAvailability, upsertAvailability, getAvailableSlots, createBooking, getBookings, Availability } from './scheduling'
import { notifyBooking } from './booking-notify'
```

- [ ] **Step 2: Add public slots + book endpoints + OPTIONS (near the other public CORS endpoints)**

In `src/server.ts`, find:
```ts
app.options('/api/chat', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/lead', (_req, res) => { allowCors(res); res.sendStatus(204) })
```
Add after it:
```ts
app.options('/api/slots', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/book', (_req, res) => { allowCors(res); res.sendStatus(204) })

// Public: available appointment slots for a bot
app.get('/api/slots', async (req, res) => {
  allowCors(res)
  const botId = typeof req.query.botId === 'string' ? req.query.botId : ''
  if (!botId) return res.status(400).json({ error: 'botId is required' })
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const result = await getAvailableSlots(botId)
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: book an appointment
app.post('/api/book', async (req, res) => {
  allowCors(res)
  const { botId, start, name, email, note } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (!botId || typeof start !== 'string' || typeof name !== 'string' || !name.trim() || !emailOk) {
    return res.status(400).json({ error: 'botId, start, name, and a valid email are required' })
  }
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const result = await createBooking(botId, start, name.trim(), email, typeof note === 'string' ? note : '')
    if ('error' in result) return res.status(409).json({ error: result.error })
    // Friendly label for the confirmation email (the widget already showed the tz-aware label to the visitor).
    const label = new Date(start).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    notifyBooking(botId, label, email, name.trim(), typeof note === 'string' ? note : '')
      .catch(e => console.error('[booking-notify] failed:', e))
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})
```

- [ ] **Step 3: Add owner availability + bookings endpoints**

In `src/server.ts`, find the `app.get('/api/account', ...)` handler and add BEFORE it (with the other owner endpoints):
```ts
// Owner: read their bot's availability (defaults if none)
app.get('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.json({ availability: null })
    const a = await getAvailability(bot.id)
    res.json({ availability: a })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: save availability
app.put('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
  const b = req.body ?? {}
  const a: Availability = {
    enabled: Boolean(b.enabled),
    timezone: typeof b.timezone === 'string' && b.timezone.trim() ? b.timezone.trim() : 'America/New_York',
    days: Array.isArray(b.days) ? b.days.filter((n: unknown) => typeof n === 'number' && n >= 1 && n <= 7) : [1,2,3,4,5],
    open_time: typeof b.open_time === 'string' ? b.open_time : '09:00',
    close_time: typeof b.close_time === 'string' ? b.close_time : '17:00',
    slot_minutes: typeof b.slot_minutes === 'number' ? b.slot_minutes : 30,
    window_days: typeof b.window_days === 'number' ? b.window_days : 30,
  }
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.status(400).json({ error: 'Create your bot first' })
    const saved = await upsertAvailability(bot.id, a)
    res.json({ availability: saved })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: upcoming bookings
app.get('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.json({ bookings: [] })
    const bookings = await getBookings(bot.id)
    res.json({ bookings })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})
```

(DB access stays in `src/scheduling.ts` via `getBookings`, consistent with the codebase's module-owns-data pattern — the server does not import `getSupabaseAdmin`.)

- [ ] **Step 4: Add bookingEnabled to /api/bot-style**

In `src/server.ts`, find the `/api/bot-style` handler body where it builds the response:
```ts
    let showBranding = true
    try {
      const sub = await getSubscription(bot.user_id)
      showBranding = sub.plan !== 'business'
    } catch { /* keep branding on error */ }
    res.json({ name: bot.name, accentColor: bot.accent_color, headerText: bot.header_text, showBranding })
```
Replace with:
```ts
    let showBranding = true
    try {
      const sub = await getSubscription(bot.user_id)
      showBranding = sub.plan !== 'business'
    } catch { /* keep branding on error */ }
    let bookingEnabled = false
    try {
      const a = await getAvailability(botId)
      bookingEnabled = a?.enabled === true
    } catch { /* default false */ }
    res.json({ name: bot.name, accentColor: bot.accent_color, headerText: bot.header_text, showBranding, bookingEnabled })
```

- [ ] **Step 5: Verify compile + full suite**

```bash
npx tsc --noEmit
npm test
```
Expected: tsc clean; all tests pass (64 existing + 3 availability + 4 slot/booking + 2 booking-notify = 73).

- [ ] **Step 6: Commit**

```bash
git add src/server.ts
git commit -m "feat: slots/book public endpoints, availability/bookings owner endpoints, bookingEnabled flag"
```

---

## Task 7: Widget booking flow

**Files:**
- Modify: `public/widget.js`

- [ ] **Step 1: Add booking UI styles**

In `public/widget.js`, find the CSS string line:
```js
    + '#nx-powered{display:block;text-align:center;margin-top:10px;font-size:11px;color:#64748B;text-decoration:none}'
    + '#nx-powered:hover{color:#A78BFA}'
```
Add after it:
```js
    + '#nx-book{display:none;width:100%;margin-top:8px;padding:9px;background:rgba(124,58,237,.15);border:1px solid rgba(167,139,250,.4);border-radius:10px;color:#A78BFA;font-weight:600;font-size:13px;cursor:pointer}'
    + '.nx-slot{display:inline-block;margin:3px;padding:7px 10px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:8px;color:#E2E8F0;font-size:12px;cursor:pointer}'
    + '.nx-slot:hover{border-color:#A78BFA}'
    + '.nx-bookform input{width:100%;margin:4px 0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:8px 10px;color:#E2E8F0;font-size:13px;outline:none;font-family:inherit}'
    + '.nx-bookform button{width:100%;margin-top:6px;padding:9px;background:linear-gradient(135deg,#7C3AED,#4F46E5);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer}'
    + '.nx-tz{font-size:11px;color:#64748B;margin:6px 0}'
```

- [ ] **Step 2: Add the Book button element**

In `public/widget.js`, find:
```js
    + '  <a id="nx-powered" href="' + ORIGIN + '/demo" target="_blank" rel="noopener">⚡ Powered by Nexara</a>'
    + '</div>'
```
Replace with:
```js
    + '  <button id="nx-book">📅 Book appointment</button>'
    + '  <a id="nx-powered" href="' + ORIGIN + '/demo" target="_blank" rel="noopener">⚡ Powered by Nexara</a>'
    + '</div>'
```

- [ ] **Step 3: Show the Book button when enabled + wire the flow**

In `public/widget.js`, find the bot-style fetch `.then(function (s) {` block. Inside it, after the `if (s.showBranding === false) {...}` block, add:
```js
      if (s.bookingEnabled) {
        var bookBtn = panel.querySelector('#nx-book')
        bookBtn.style.display = 'block'
        bookBtn.addEventListener('click', openBooking)
      }
```

Then, before the final `})();` of the IIFE (after the email handler), add these functions:
```js
  function openBooking() {
    addMsg('bot', 'Let me check available times…')
    fetch(ORIGIN + '/api/slots?botId=' + encodeURIComponent(botId))
      .then(function (r) { return r.json() })
      .then(function (data) {
        if (!data.enabled || !data.slots || !data.slots.length) {
          addMsg('bot', 'Sorry, there are no open times right now. Please leave your email and we’ll reach out.')
          return
        }
        var wrap = document.createElement('div')
        wrap.className = 'nx-msg nx-bot'
        wrap.innerHTML = '<div class="nx-tz">Times in ' + data.timezone + '</div>'
        data.slots.slice(0, 24).forEach(function (slot) {
          var b = document.createElement('button')
          b.className = 'nx-slot'
          b.textContent = slot.label
          b.addEventListener('click', function () { showBookForm(slot) })
          wrap.appendChild(b)
        })
        msgsEl.appendChild(wrap)
        msgsEl.scrollTop = msgsEl.scrollHeight
      })
      .catch(function () { addMsg('bot', 'Could not load times, please try again.') })
  }

  function showBookForm(slot) {
    var form = document.createElement('div')
    form.className = 'nx-msg nx-bot nx-bookform'
    form.innerHTML = '<div style="margin-bottom:4px">Booking <strong>' + slot.label + '</strong></div>'
      + '<input id="nx-bk-name" placeholder="Your name" />'
      + '<input id="nx-bk-email" type="email" placeholder="you@email.com" />'
      + '<input id="nx-bk-note" placeholder="Anything we should know? (optional)" />'
      + '<button id="nx-bk-confirm">Confirm booking</button>'
    msgsEl.appendChild(form)
    msgsEl.scrollTop = msgsEl.scrollHeight
    form.querySelector('#nx-bk-confirm').addEventListener('click', function () {
      var name = form.querySelector('#nx-bk-name').value.trim()
      var email = form.querySelector('#nx-bk-email').value.trim()
      var note = form.querySelector('#nx-bk-note').value.trim()
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { addMsg('bot', 'Please enter your name and a valid email.'); return }
      var btn = form.querySelector('#nx-bk-confirm')
      btn.disabled = true; btn.textContent = 'Booking…'
      fetch(ORIGIN + '/api/book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ botId: botId, start: slot.start, name: name, email: email, note: note }),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d } }) })
        .then(function (res) {
          if (res.ok && res.d.ok) addMsg('bot', '✅ Booked for ' + slot.label + '! A confirmation was sent to ' + email + '.')
          else { addMsg('bot', res.d.error || 'Could not book that time.'); btn.disabled = false; btn.textContent = 'Confirm booking' }
        })
        .catch(function () { addMsg('bot', 'Something went wrong, please try again.'); btn.disabled = false; btn.textContent = 'Confirm booking' })
    })
  }
```

- [ ] **Step 4: Commit**

```bash
git add public/widget.js
git commit -m "feat: widget appointment booking flow (slot picker + confirm)"
```

---

## Task 8: Dashboard Appointments card

**Files:**
- Modify: `public/dashboard.html`

- [ ] **Step 1: Add the Appointments card**

In `public/dashboard.html`, find the closing of the "3. Captured leads" card:
```html
    <div class="card">
      <h2>3. Captured leads</h2>
      <div id="leads"><div class="empty">No leads yet.</div></div>
    </div>
```
Add AFTER it:
```html
    <div class="card">
      <h2>Appointments</h2>
      <label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;text-transform:none;letter-spacing:0;font-size:14px;color:#CBD5E1">
        <input type="checkbox" id="av-enabled" style="width:auto;margin:0"/> Enable appointment booking on the widget
      </label>
      <div style="display:flex;gap:16px;flex-wrap:wrap">
        <div style="flex:1;min-width:160px"><label>Timezone</label><input type="text" id="av-tz" placeholder="America/New_York"/></div>
        <div><label>Slot length</label>
          <select id="av-slot" style="width:120px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:11px 14px;color:#E2E8F0">
            <option value="15">15 min</option><option value="30" selected>30 min</option><option value="45">45 min</option><option value="60">60 min</option>
          </select>
        </div>
        <div><label>Booking window (days)</label><input type="number" id="av-window" value="30" style="width:120px"/></div>
      </div>
      <div style="display:flex;gap:16px;flex-wrap:wrap">
        <div><label>Open time</label><input type="time" id="av-open" value="09:00" style="width:140px"/></div>
        <div><label>Close time</label><input type="time" id="av-close" value="17:00" style="width:140px"/></div>
      </div>
      <label style="margin-top:6px">Days open</label>
      <div id="av-days" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;font-size:13px;color:#CBD5E1"></div>
      <button class="btn" id="av-save">Save availability</button>
      <span class="status" id="av-status"></span>
      <h2 style="margin-top:24px;font-size:15px">Upcoming bookings</h2>
      <div id="bookings"><div class="empty">No bookings yet.</div></div>
    </div>
```

- [ ] **Step 2: Add the dashboard JS (load + save availability, render day checkboxes, list bookings)**

In `public/dashboard.html`, find the end of `init()` where it calls loaders:
```js
      await loadBot()
      await loadLeads()
      await loadAccount()
```
Add after `await loadAccount()`:
```js
      buildDayCheckboxes()
      await loadAvailability()
      await loadBookings()
```

Then add these functions in the same `<script>` (e.g., after `loadLeads`):
```js
    const DAY_NAMES = [['1','Mon'],['2','Tue'],['3','Wed'],['4','Thu'],['5','Fri'],['6','Sat'],['7','Sun']]

    function buildDayCheckboxes() {
      const wrap = document.getElementById('av-days')
      wrap.innerHTML = DAY_NAMES.map(function (d) {
        return '<label style="display:flex;align-items:center;gap:4px;text-transform:none;letter-spacing:0;color:#CBD5E1"><input type="checkbox" class="av-day" value="' + d[0] + '" style="width:auto;margin:0"/>' + d[1] + '</label>'
      }).join('')
    }

    async function loadAvailability() {
      const res = await fetch('/api/availability', { headers: { 'Authorization': 'Bearer ' + token } })
      if (!res.ok) return
      const { availability } = await res.json()
      const a = availability || { enabled: false, timezone: 'America/New_York', days: [1,2,3,4,5], open_time: '09:00', close_time: '17:00', slot_minutes: 30, window_days: 30 }
      document.getElementById('av-enabled').checked = !!a.enabled
      document.getElementById('av-tz').value = a.timezone
      document.getElementById('av-open').value = a.open_time
      document.getElementById('av-close').value = a.close_time
      document.getElementById('av-slot').value = String(a.slot_minutes)
      document.getElementById('av-window').value = a.window_days
      document.querySelectorAll('.av-day').forEach(function (cb) { cb.checked = a.days.indexOf(Number(cb.value)) !== -1 })
    }

    document.getElementById('av-save').addEventListener('click', async function () {
      const days = Array.from(document.querySelectorAll('.av-day:checked')).map(function (cb) { return Number(cb.value) })
      const btn = document.getElementById('av-save'), status = document.getElementById('av-status')
      btn.disabled = true; status.style.color = '#64748B'; status.textContent = 'Saving…'
      try {
        const res = await fetch('/api/availability', {
          method: 'PUT', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
          body: JSON.stringify({
            enabled: document.getElementById('av-enabled').checked,
            timezone: document.getElementById('av-tz').value,
            days: days,
            open_time: document.getElementById('av-open').value,
            close_time: document.getElementById('av-close').value,
            slot_minutes: Number(document.getElementById('av-slot').value),
            window_days: Number(document.getElementById('av-window').value),
          }),
        })
        if (res.ok) { status.style.color = '#34D399'; status.textContent = 'Saved ✓' }
        else { const d = await res.json(); status.style.color = '#F87171'; status.textContent = d.error || 'Failed' }
      } catch { status.style.color = '#F87171'; status.textContent = 'Network error' }
      finally { btn.disabled = false }
    })

    async function loadBookings() {
      const res = await fetch('/api/bookings', { headers: { 'Authorization': 'Bearer ' + token } })
      if (!res.ok) return
      const { bookings } = await res.json()
      const el = document.getElementById('bookings')
      if (!bookings || !bookings.length) { el.innerHTML = '<div class="empty">No bookings yet.</div>'; return }
      el.innerHTML = bookings.map(function (b) {
        return '<div class="lead"><span class="email">' + esc(b.visitor_name) + '</span><span class="msg">' + esc(b.visitor_email) + '</span><span class="ts">' + new Date(b.slot_start).toLocaleString() + '</span></div>'
      }).join('')
    }
```

(`esc` already exists in this file from the leads rendering.)

- [ ] **Step 3: Commit**

```bash
git add public/dashboard.html
git commit -m "feat: dashboard appointments card (availability + bookings)"
```

---

## Task 9: End-to-End Verification

**Files:** none (verification only)

- [ ] **Step 1: Full suite + tsc**

```bash
npx tsc --noEmit
npm test
```
Expected: tsc clean; 73 tests pass.

- [ ] **Step 2: Local end-to-end (requires the SQL from Task 1 applied)**

```bash
npm run dev
```
Using a fresh confirmed test user + token (reuse the project's existing test pattern), exercise via the API:
1. `PUT /api/availability` with `{ enabled:true, timezone:'America/New_York', days:[1,2,3,4,5], open_time:'09:00', close_time:'17:00', slot_minutes:30, window_days:14 }` → 200.
2. Create/confirm the user has a bot (`PUT /api/bot`). Get its id.
3. `GET /api/slots?botId=<id>` → `enabled:true` and a non-empty `slots` array with `start` + `label`.
4. `POST /api/book` with `{ botId, start:<first slot.start>, name:'Test', email:'test@example.com' }` → `{ ok:true }`.
5. `GET /api/slots` again → the booked slot is gone.
6. `POST /api/book` again with the same start → `409 { error: 'That slot was just taken…' }` (or "isn't available").
7. `GET /api/bookings` (owner, authed) → shows the booking.

- [ ] **Step 3: Deploy**

```bash
git add -A
git commit -m "chore: appointment booking verified"
git push
```

- [ ] **Step 4: Production smoke test**

After Railway deploys (~2-3 min):
1. On `/dashboard`, the **Appointments** card appears; enable booking, set hours, Save.
2. Visit `/demo` (or the pampered-paw test page) → the widget shows **📅 Book appointment** → click → slots load → pick one → enter name/email → Confirm → success message.
3. `/dashboard` → the booking shows under Upcoming bookings; confirmation emails arrive.

---

## Done

The agent can now book appointments: owners set availability in the dashboard, the widget offers a live slot picker, bookings are race-safe (no double-booking), and both parties get confirmation emails. ~73 tests passing.
