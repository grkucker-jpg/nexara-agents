# Nexara — Widget Customization — Design Spec
**Date:** 2026-05-30
**Status:** Approved
**Part of:** Polish sub-project 2 of 4 (1 ✅ lead-notify; remaining: Business tier, website crawl)

## Overview

Let bot owners customize their chat widget's **accent color** and **header text** from the dashboard, so the embedded widget matches their brand. Defaults preserve today's exact look.

## Data Model

Add two columns to the existing `bots` table (manual SQL, run by user):
```sql
alter table public.bots add column if not exists accent_color text not null default '#7C3AED';
alter table public.bots add column if not exists header_text text not null default 'Chat with us';
```
Defaults = current widget violet + current header, so existing bots are unchanged.

## Backend

`src/bots.ts`:
- `Bot` interface gains `accent_color: string` and `header_text: string`.
- `getBotByUser` and `getBotById` select these columns too (so dashboard pre-fills; getBotById already used internally).
- `upsertBot` signature extended to `upsertBot(userId, name, knowledge, accentColor, headerText)` and writes all five.
- New `getBotStyle(botId)`: selects only `name, accent_color, header_text` (public-safe; no knowledge/user_id), returns `{ name, accent_color, header_text } | null` (PGRST116 → null).

`src/server.ts`:
- `PUT /api/bot` (auth'd) accepts optional `accentColor` and `headerText` in the body; passes them to `upsertBot`, defaulting to `'#7C3AED'` / `'Chat with us'` when absent.
- New **public + CORS** `GET /api/bot-style` with `?botId=` query → `{ name, accentColor, headerText }`; 400 if no botId, 404 if not found. Reuses the existing `allowCors` helper; add an OPTIONS preflight for it.

## Dashboard (`public/dashboard.html`)
In the Configure card, add:
- An accent color `<input type="color">` (label "Accent color").
- A header text `<input type="text">` (label "Chat header text", placeholder "Chat with us").
Load current values in `loadBot()`; include them in the Save `PUT /api/bot` body.

## Widget (`public/widget.js`)
On load (before/at render), fetch `GET ${ORIGIN}/api/bot-style?botId=…`. Then:
- Apply `accentColor` to: the bubble background, the header bar background, the Send button, the email-send button, and user message bubbles.
- Set the header text to `headerText`.
- If the fetch fails or returns nothing, keep the current hardcoded violet + "Chat with us" (graceful fallback).

Implementation note: the widget currently hardcodes `linear-gradient(135deg,#7C3AED,#4F46E5)` / `#7C3AED` in several spots and the header string "Chat with us". Set these dynamically from the fetched style (solid accent color is fine), after the style loads, by setting element styles / header textContent.

## Testing
- `tests/bots.test.ts`: update mock data + assertions to include `accent_color` and `header_text`; verify `upsertBot` passes them through; add a `getBotStyle` test (returns the public style fields; null on PGRST116).
- Existing 53 tests remain green (plus the updated/added bot tests).

## Error Handling
- `/api/bot-style`: 400 missing botId, 404 not found, 500 on error.
- Widget style fetch failure → silent fallback to current defaults (never breaks the widget).
- Invalid/empty color or header on save → server defaults them.

## Out of Scope
- Greeting message, widget position, light/dark theme (possible later).
- Logo upload.

## Environment
No new env vars.
