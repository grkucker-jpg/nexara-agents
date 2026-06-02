# Nexara — Multi-Date Booking — Design Spec
**Date:** 2026-06-01
**Status:** Approved

## Overview

Let a visitor book **several date+time slots in one flow** (e.g. a landscaping customer books 3 separate days at once), as an opt-in per-bot setting. Reuses the existing booking system: one `bookings` row per slot, the existing race-safe `createBooking`, looped. Best-effort on conflict (book the available days, flag the one that was just taken). One combined confirmation email listing all dates.

Off by default — nothing changes for any existing bot until an owner enables it. Single-appointment businesses (restaurants, wineries, salons) keep today's clean one-booking flow.

## Decisions (locked with user)
- **Per-bot toggle** ("Allow booking several dates at once"), default off.
- **Best-effort conflict handling**: book the available slots, return the failed ones so the widget can say "Sat 2pm was just taken, pick another."
- **Cap: 6 dates** per booking.

## Data Model (manual SQL — one line)

```sql
alter table public.availability add column if not exists multi_day boolean not null default false;
```

Bookings table is unchanged (one row per slot; `UNIQUE(bot_id, slot_start)` already prevents double-booking).

## Modules

### `src/scheduling.ts`
- `Availability` interface gains `multi_day: boolean`. The `COLS` select constant adds `multi_day`. `upsertAvailability` writes it.
- New `createBookings(botId: string, startsISO: string[], name: string, email: string, note: string): Promise<{ booked: { id: string; start: string }[]; failed: { start: string; error: string }[] }>`:
  - De-duplicates `startsISO`, caps at 6.
  - Loops the existing `createBooking(botId, start, name, email, note)` per slot (already re-validates the slot and handles the `23505` unique-violation), aggregating into `booked` / `failed`.
  - Never throws for an individual slot conflict — that goes into `failed`.

### `src/ics.ts`
- Add `buildIcsInvites(events: (IcsEvent & { uid: string })[], organizerEmail: string, attendeeEmail: string): string` — a single `METHOD:REQUEST` calendar containing one `VEVENT` per booked slot (each with `ORGANIZER`, `ATTENDEE;RSVP=TRUE`, `STATUS:CONFIRMED`). Reuses the existing `vevent()` + `wrapCalendar(..., 'REQUEST')`. The single-event `buildIcsInvite` and the PUBLISH feed builder are unchanged.

### `src/booking-notify.ts`
- New `notifyBookings(botId: string, bookings: { id: string; start: string; label: string }[], visitorEmail: string, visitorName: string, note: string): Promise<void>`:
  - One email to the **visitor** and one to the **owner**, each listing all booked dates (the `label`s) instead of a single date.
  - Respects `availability.send_invites`: when on, attaches a **single** `invite.ics` (per recipient) built with `buildIcsInvites` covering all slots (uid = `bookingId + '@nexara'` per event), `contentType: 'text/calendar; method=REQUEST; charset=utf-8'`. When off, no attachment.
  - HTML-escapes visitor name/note (reuses `escapeHtml`).
- The single-booking `notifyBooking` is unchanged (used when only one date is booked, including the legacy single path).

### `src/server.ts`
- **`POST /api/book`**: accept an optional `starts: string[]` in addition to the existing single `start`.
  - If `starts` is a non-empty array: validate it's 1–6 strings; require `name` + valid `email` (same regex as today). Call `createBookings(...)`. Build a `label` for each booked slot (same `toLocaleString` format as today). Fire `notifyBookings(botId, booked, email, name, note)` (or `notifyBooking` if exactly one booked) fire-and-forget. Respond `{ ok: true, booked: [{ start, label }], failed: [{ start, error }] }`.
  - Else: the existing single-`start` path, unchanged.
  - Rate limiting (existing `tooMany(req, res, 'book', 10)`) still applies.
- **`/api/bot-style`**: also return `multiDay: a.multi_day` (from the availability read it already does), so the widget knows whether to show the multi-date UI.

### `public/dashboard.html`
- In the Appointments card, add a checkbox **"Allow booking several dates at once"** (`id="av-multi"`), default unchecked. `loadAvailability` sets it from `a.multi_day`; the av-save body includes `multiDay: checkbox.checked`. `PUT /api/availability` accepts `multiDay` (boolean, default false) and passes it through `upsertAvailability`.

### `public/widget.js`
- `/api/bot-style` response: capture `multiDay`.
- Booking flow:
  - **`multiDay` off** → unchanged (date → time → name/email → confirm one).
  - **`multiDay` on** → after the visitor taps a time slot, instead of jumping straight to the name/email form, add the chosen slot to a **"Your dates"** list (chip with a remove ✕) and reset the date picker so they can add another (cap 6, with a gentle message at the cap). Below the list: the name/email/note fields + a **"Confirm N date(s)"** button.
  - On confirm: `POST /api/book` with `{ botId, starts: [...selected], name, email, note }`. Handle `{ booked, failed }`:
    - Show a success message listing the booked dates.
    - For each `failed`, show "<label> was just taken — please pick another." and keep the picker open so they can re-add. *(Note: per the em-dash-free copy convention, use a comma or "just taken, pick another", not an em-dash.)*

## Testing
- `tests/scheduling.test.ts`: `createBookings` books all slots on success (returns `booked` with ids, empty `failed`); on a `23505` for one slot, returns the other slots in `booked` and that slot in `failed`. Existing `createBooking` + availability tests updated for the `multi_day` column (add to fixtures/COLS expectations).
- `tests/ics.test.ts`: `buildIcsInvites` emits `METHOD:REQUEST`, one `VEVENT` per event with `ORGANIZER`/`ATTENDEE;RSVP=TRUE`/`STATUS:CONFIRMED` and each UID; feed/single builders stay `PUBLISH`/single.
- `tests/booking-notify.test.ts`: `notifyBookings` sends two emails (visitor + owner) each listing multiple dates; attaches one `invite.ics` with multiple events when `send_invites` true; none when false.
- `public/widget.js`: `node --check` syntax pass (no unit harness for the widget).
- All existing tests stay green; `notifyBooking` and single-`start` `/api/book` behavior unchanged.

## Error Handling
- Individual slot conflicts never fail the whole request — they return in `failed`.
- Notifications are best-effort (fire-and-forget) — a failed email never blocks the booking response.
- `starts` with > 6 entries is truncated to 6 (or rejected with a clear message — truncate is friendlier; spec chooses truncate in `createBookings`).
- Empty `starts` → fall through to the single-`start` validation (so a malformed request still returns the existing 400).
- `multi_day` missing on an availability row → treated as false.

## Out of Scope
- A "booking group" entity (cancel-all / view-as-one-order). Each date remains an independent booking.
- Recurring patterns ("every Tuesday for a month"). This is explicit multi-date selection only.
- Variable-duration "jobs" — slots are still fixed-length per `slot_minutes`.

## Environment
No new env vars.
