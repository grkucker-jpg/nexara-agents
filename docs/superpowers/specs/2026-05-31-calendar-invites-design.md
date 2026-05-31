# Nexara — Auto-adding Calendar Invites + Toggle — Design Spec
**Date:** 2026-05-31
**Status:** Approved

## Overview

Upgrade booking confirmation emails so the attached calendar event is a real **invitation** (`METHOD:REQUEST` with organizer + attendee) that Gmail/Outlook/Apple Mail auto-add (or one-tap RSVP), instead of a generic "add to calendar" attachment. Add a dashboard toggle to turn calendar invites on/off. Use the booking's id as the invite UID so it never duplicates the subscribed-feed event.

Honest limitation (not promised in UI): truly zero-click add depends on each recipient's mail/calendar settings; we can't override that. The subscribed feed remains the always-automatic path.

## Data Model (manual SQL — one line)

```sql
alter table public.availability add column if not exists send_invites boolean not null default true;
```

## Modules

### `src/ics.ts`
- Extend `IcsEvent` (and the internal `vevent` helper) to optionally carry `organizerEmail?`, `attendeeEmail?`.
- Add `buildIcsInvite(ev: IcsEvent & { uid: string; organizerEmail: string; attendeeEmail: string }): string` — a single-event calendar with `METHOD:REQUEST`, and the VEVENT including `ORGANIZER:mailto:<organizer>`, `ATTENDEE;RSVP=TRUE:mailto:<attendee>`, and `STATUS:CONFIRMED`.
- `buildIcs` (single, PUBLISH, random uid) and `buildIcsCalendar` (feed, PUBLISH) keep current behavior. The feed is unchanged (PUBLISH).
- The `vevent` helper gains optional ORGANIZER/ATTENDEE/STATUS lines, emitted only when those fields are present.

### `src/scheduling.ts`
- `Availability` interface gains `send_invites: boolean`. `COLS` includes `send_invites`. `upsertAvailability` writes it. (Defaults to true at the DB level; the server defaults missing values to true.)
- `createBooking` returns `{ ok: true; id: string } | { error: string }` — the insert uses `.select('id').single()` to return the new booking id.

### `src/booking-notify.ts`
- Signature unchanged externally except it now also receives the booking id: `notifyBooking(botId, bookingId, startISO, whenLabel, visitorEmail, visitorName, note)`.
- Loads availability (already does for slot duration). Reads `send_invites` (default true if no availability row).
- If `send_invites` is true: build a per-recipient invite via `buildIcsInvite` with `uid = bookingId + '@nexara'`, `organizerEmail` = the address parsed from `FROM` (e.g. `onboarding@resend.dev`), `attendeeEmail` = that email's recipient. Attach as `{ filename: 'invite.ics', content: <base64>, contentType: 'text/calendar; method=REQUEST; charset=utf-8' }`.
- If `send_invites` is false: send the same confirmation emails with **no** attachment (and drop the "calendar invite attached" line — use a plain confirmation line).
- Each recipient (visitor, owner) gets their own invite with themselves as the attendee.

### `src/server.ts`
- `createBooking` now returns an id; in `/api/book`, pass `result.id` to `notifyBooking(botId, result.id, start, label, email, name, note)`.
- `PUT /api/availability` accepts `send_invites` (boolean, default true) and passes it through `upsertAvailability`.

### `public/dashboard.html`
- In the Appointments card, add a checkbox **"Send calendar invites with booking emails (auto-adds to attendees' calendars)"** (`id="av-invites"`), default checked.
- `loadAvailability` sets it from `a.send_invites`; the Save handler includes `send_invites: checkbox.checked` in the PUT body.

## Testing
- `tests/ics.test.ts`: `buildIcsInvite` emits `METHOD:REQUEST`, `ORGANIZER:mailto:...`, `ATTENDEE;RSVP=TRUE:mailto:...`, `STATUS:CONFIRMED`, and the given UID. `buildIcs`/`buildIcsCalendar` stay `METHOD:PUBLISH` (regression check).
- `tests/booking-notify.test.ts`: when `send_invites` true (default), both emails include an `invite.ics` attachment with the booking-id UID and the recipient as attendee; when `send_invites` false, no attachments. (Mock getAvailability to control the flag.)
- `tests/scheduling.test.ts`: `createBooking` returns `{ ok:true, id }` on success (update the insert mock to a `.select().single()` chain returning an id); existing slot/limit tests still pass.
- Existing 92 tests stay green (signatures updated where needed).

## Error Handling
- Invite send is still best-effort (server calls notifyBooking fire-and-forget). A bad/declined attachment never blocks the booking.
- `send_invites` missing (older availability rows) → treated as true.
- Organizer/attendee parsing: if FROM has no parseable address, fall back to `onboarding@resend.dev`.

## Out of Scope
- Two-way Google Calendar OAuth sync.
- Reminders/alarms (VALARM), recurring events, RSVP handling back into Nexara.

## Environment
No new env vars.
