# Nexara — Calendar Feed Subscription — Design Spec
**Date:** 2026-05-31
**Status:** Approved

## Overview

Let owners "link" their calendar by subscribing to a private iCalendar feed URL. All their bot's bookings then appear automatically in Google/Apple/Outlook and update on each sync. One-way (Nexara → calendar), read-only, no OAuth, free. No DB migration — the feed token is an HMAC of the bot id + server secret, verified server-side.

## Token (no DB column)

`calendarToken(botId)` = first 32 hex chars of `HMAC-SHA256(botId, SECRET)` where SECRET = `process.env.SUPABASE_SERVICE_ROLE_KEY` (server-only). `verifyCalendarToken(botId, token)` recomputes and compares (constant-time-ish via equality of hex strings). Unguessable without the secret; nothing stored.

## Modules

`src/calendar-feed.ts`:
- `calendarToken(botId: string): string`
- `verifyCalendarToken(botId: string, token: string): boolean`

`src/ics.ts` (extend):
- Refactor the single VEVENT block of `buildIcs` into a private `vevent({ uid, startISO, durationMinutes, summary, description })` helper.
- `buildIcs` keeps current behavior (random uid) by delegating to `vevent`.
- Add `buildIcsCalendar(events: { uid: string; startISO: string; durationMinutes: number; summary: string; description: string }[]): string` → one VCALENDAR wrapping all the VEVENTs (CRLF, METHOD:PUBLISH).

`src/scheduling.ts` (extend):
- `getBookingsForFeed(botId): Promise<BookingRow[]>` → bookings with `status='booked'` and `slot_start >= now - 60 days`, ordered ascending (recent history + all upcoming). Reuses the `BookingRow` shape.

## Endpoints (`src/server.ts`)

- `GET /api/calendar-url` (requireAuth): get the owner's bot; if none → `{ url: null }`; else compute `calendarToken(bot.id)` and return `{ url: \`${PUBLIC_URL}/calendar/${bot.id}/${token}.ics\` }`.
- `GET /calendar/:botId/:token.ics` (public, no auth): verify `verifyCalendarToken(botId, token)` → 404 if invalid. Load the bot (for slot duration via `getAvailability(botId)?.slot_minutes ?? 30`), `getBookingsForFeed(botId)`, map to events (uid = booking id + '@nexara', start = slot_start, duration, summary = `Booking: <visitor_name>`, description = `<visitor_email>` + note), `buildIcsCalendar(...)`. Respond `text/calendar; charset=utf-8` with the feed body. Always 200 with a valid (possibly empty) calendar when the token is valid.
  - Note: the `:token.ics` param — Express route `'/calendar/:botId/:token.ics'` would treat `.ics` literally; instead use route `'/calendar/:botId/:token'` and strip a trailing `.ics` from `req.params.token` (e.g. `token.replace(/\.ics$/, '')`). The generated URL includes `.ics` so calendar apps are happy.

## Dashboard (`public/dashboard.html`)

In the Appointments card (below Upcoming bookings, or near Save), add a **"Subscribe in your calendar"** block:
- A read-only display of the feed URL (loaded from `GET /api/calendar-url`) + a Copy button.
- One line: "Add this URL to Google/Apple/Outlook as a subscribed calendar — your bookings appear automatically and stay in sync."
- Loaded in `init()` after `loadBookings()` via a `loadCalendarUrl()` function. If `url` is null (no bot yet), hide/placeholder.

## Testing

- `tests/ics.test.ts` (extend): `buildIcsCalendar` produces one VCALENDAR containing multiple VEVENTs with the given stable UIDs and correct DTSTART/DTEND.
- `tests/calendar-feed.test.ts`: `calendarToken` is deterministic for a given botId+secret; different bots → different tokens; `verifyCalendarToken` returns true for the right token, false for a wrong one.
- Existing 83 tests stay green.

## Error Handling
- Invalid/missing token on `/calendar/:botId/:token` → 404.
- Valid token but no bookings → valid empty VCALENDAR (calendar apps accept it).
- `/api/calendar-url` with no bot → `{ url: null }`.
- Feed generation errors → 500 (rare; logged).

## Out of Scope
- Two-way Google Calendar sync (OAuth — separate future project).
- Per-event reminders/alarms, attendee RSVP, timezone-specific VTIMEZONE blocks (UTC instants are used, which all calendar apps render in the viewer's local zone).
- Token rotation UI.

## Environment
No new env vars (reuses SUPABASE_SERVICE_ROLE_KEY as the HMAC secret, and PUBLIC_URL).
