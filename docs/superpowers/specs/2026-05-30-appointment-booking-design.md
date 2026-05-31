# Nexara — Appointment Booking (Nexara-native) — Design Spec
**Date:** 2026-05-30
**Status:** Approved

## Overview

Give the support agent a new capability: **booking appointments**. The owner sets recurring availability in the dashboard; the embedded widget shows a "📅 Book appointment" button that opens a live slot picker (backend is the source of truth — no LLM hallucination, no double-booking); the visitor picks a slot + enters name/email; a booking is created and confirmation emails go to both the visitor and the owner. This turns Nexara from an FAQ bot into an action agent.

Booking is a structured widget flow (NOT LLM tool-calling) for reliability. It is a capability of the existing single bot, toggled on per bot. One bot per account remains (multiple bots still deferred).

## Data Model (manual SQL, run by user)

```sql
create table public.availability (
  bot_id uuid primary key references public.bots(id) on delete cascade,
  enabled boolean not null default false,
  timezone text not null default 'America/New_York',
  days jsonb not null default '[1,2,3,4,5]'::jsonb,   -- weekday numbers, Luxon: 1=Mon..7=Sun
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

RLS on; all access backend-mediated via service role (same pattern as other tables). The UNIQUE(bot_id, slot_start) is the race-safe guard against double-booking.

`days` uses Luxon weekday numbers: **1=Monday … 7=Sunday**.

## Dependency
Add `luxon` (+ `@types/luxon` dev) for timezone-correct slot math.

## Module: `src/scheduling.ts`

Types:
```ts
export interface Availability {
  enabled: boolean; timezone: string; days: number[];
  open_time: string; close_time: string; slot_minutes: number; window_days: number;
}
export interface Slot { start: string; label: string } // start = UTC ISO; label in business tz
```

Functions (all via `getSupabaseAdmin()`):
- `getAvailability(botId): Promise<Availability | null>` — select the row; PGRST116 → null.
- `upsertAvailability(botId, fields): Promise<Availability>` — upsert on bot_id.
- `getAvailableSlots(botId): Promise<{ enabled: boolean; timezone: string; slots: Slot[] }>`:
  - Load availability; if none or `enabled=false` → `{ enabled:false, timezone:'', slots:[] }`.
  - Using Luxon in `availability.timezone`, iterate each day from "today" through `window_days`. If the day's weekday is in `days`, generate slot start times from `open_time` to `close_time` stepped by `slot_minutes` (a slot is valid only if start + slot_minutes ≤ close_time).
  - Each candidate slot's UTC instant = `DateTime.fromObject({y,mo,d,h,mi}, {zone: timezone}).toUTC()`. Drop slots whose start ≤ now. 
  - Load existing `bookings` for this bot with `status='booked'` and `slot_start >= now`; drop any candidate matching a booked instant.
  - Cap to the next 60 open slots. Each `Slot` = `{ start: utcISO, label: DateTime(in tz).toFormat("ccc, LLL d · h:mm a") }`.
- `createBooking(botId, startISO, name, email, note): Promise<{ ok: true } | { error: string }>`:
  - Validate `startISO` parses to a valid date; validate it is one of the currently-available slots (recompute and check membership) — if not, return `{ error: 'That time isn’t available.' }`.
  - Insert `{ bot_id, slot_start: startISO, visitor_name, visitor_email, note }`. If the insert errors with a unique violation (code `23505`) → `{ error: 'That slot was just taken — please pick another.' }`. Other errors throw.
  - On success → `{ ok: true }`.

## Module: `src/booking-notify.ts`
`notifyBooking(botId, startLabel, visitorEmail, visitorName, note)`: best-effort emails via Resend (same construction as `lead-notify.ts`):
- To the **visitor**: subject "Your appointment is confirmed", body with the time label + business/bot name.
- To the **owner** (looked up via `getBotById(botId).user_id` → Supabase admin `getUserById` email): subject "New booking: <name>", body with name, email, time, note, link to `${PUBLIC_URL}/dashboard`.
Failures are caught/logged by the caller; never block the booking response.

## Server (`src/server.ts`)
Public + CORS (add OPTIONS preflights):
- `GET /api/slots` — `?botId=` → `getAvailableSlots(botId)` → `{ enabled, timezone, slots }`. 400 if no botId; 404 if bot not found.
- `POST /api/book` — `{ botId, start, name, email, note? }`. Validate botId exists, name non-empty, email regex valid, start present. Call `createBooking`; on `{ ok }` fire `notifyBooking` best-effort and return `{ ok: true }`; on `{ error }` return 409 `{ error }`.
- `/api/bot-style`: add `bookingEnabled` (from `getAvailability(botId)?.enabled === true`) to its response.

Owner (requireAuth), keyed off the user's bot (via `getBotByUser(userId)` → bot.id):
- `GET /api/availability` → the bot's availability (or sensible defaults if none).
- `PUT /api/availability` → validate + `upsertAvailability(botId, …)`; body: enabled, timezone, days[], open_time, close_time, slot_minutes, window_days.
- `GET /api/bookings` → upcoming bookings (`slot_start >= now`, status 'booked', ordered ascending) for the owner's bot.

## Widget (`public/widget.js`)
- On load, the `/api/bot-style` fetch now also returns `bookingEnabled`. If true, render a "📅 Book appointment" button in the footer (scoped `#nx-book`).
- Click → fetch `/api/slots?botId=` → render a slot list grouped by day (buttons). Picking a slot reveals a small form (name + email + optional note) + "Confirm". Confirm → `POST /api/book` → on success show "✅ Booked! A confirmation was sent to your email."; on error show the message and let them pick again.
- Times displayed using each slot's `label`; show a small "Times in <timezone>" note. All scoped styling, consistent with the widget.

## Dashboard (`public/dashboard.html`)
New "Appointments" card:
- A toggle/checkbox "Enable appointment booking".
- Timezone (text input, default America/New_York), day checkboxes (Mon–Sun), open/close time inputs (`type="time"`), slot length (select: 15/30/45/60), booking window days (number).
- Save button → `PUT /api/availability`.
- "Upcoming bookings" list below → from `GET /api/bookings` (name, email, time label).

## Testing
- `tests/scheduling.test.ts` (mock Supabase + fix the clock with vi.useFakeTimers / a fixed `now`):
  - generates slots only on enabled weekdays, within open/close, stepped by slot_minutes;
  - excludes past slots and already-booked slots;
  - respects window_days;
  - disabled/no availability → `{ enabled:false, slots:[] }`;
  - `createBooking` inserts on a valid open slot; returns the "just taken" error on unique-violation (23505); returns "isn’t available" for a non-slot time.
- `tests/booking-notify.test.ts` (mock Supabase admin + Resend): sends visitor + owner emails; throws on Resend error.
- Existing 64 tests remain green.

## Error Handling
- `/api/slots` bad/missing botId → 400/404; disabled → `{ enabled:false }`.
- `/api/book`: invalid email/name/start → 400; slot taken/invalid → 409 with message; booking succeeds even if the confirmation email fails (best-effort).
- Widget: network/booking errors shown inline; visitor can retry.
- Double-booking race → caught by the UNIQUE constraint, surfaced as a friendly "pick another" message.

## Out of Scope (later)
- Cancellation / rescheduling by visitors.
- Multiple service types / per-service durations.
- Google Calendar sync.
- Per-visitor timezone display (shown in business tz for now).
- Buffers between appointments, blackout dates, capacity > 1 per slot.

## Manual Setup (user, guided)
1. Run the `availability` + `bookings` SQL in Supabase.
(No new env vars; luxon installs via npm.)

## Environment
No new env vars. Reuses Supabase, Resend, PUBLIC_URL.
