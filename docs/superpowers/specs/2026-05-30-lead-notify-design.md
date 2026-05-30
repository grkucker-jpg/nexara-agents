# Nexara — Email Owner on New Lead — Design Spec
**Date:** 2026-05-30
**Status:** Approved
**Part of:** Polish sub-project 1 of 4 (others: widget customization, Business tier, website crawl)

## Overview

When a visitor submits their email through a bot's chat widget, instantly email the **bot owner** so they know a lead came in. Leads are worthless if the owner doesn't see them.

## How it fits

The `/api/lead` endpoint already validates and saves the lead (`saveLead`). We add a best-effort owner notification after the save. Reuses the existing Resend integration (same as `src/waitlist.ts`).

## New module: `src/lead-notify.ts`

`notifyOwnerOfLead(userId: string, leadEmail: string, message: string): Promise<void>`
- Looks up the owner's email via Supabase admin: `getSupabaseAdmin().auth.admin.getUserById(userId)` → `data.user.email`.
- If no email found, return silently (nothing to notify).
- Sends an email via Resend:
  - from: `process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'` (same sender as waitlist)
  - to: the owner's email
  - subject: `New lead from your Nexara bot: <leadEmail>`
  - html: shows the lead email, their message/question, and a timestamp, plus a link to the dashboard (`${PUBLIC_URL}/dashboard`).
- Any error throws to the caller (the caller wraps in try/catch — see below). Internally uses the same Resend client construction as waitlist.

## Server change: `src/server.ts`

In the existing `POST /api/lead` handler, after `await saveLead(botId, email, ...)` succeeds, fire the notification best-effort:
```ts
notifyOwnerOfLead(bot.user_id, email, typeof message === 'string' ? message : '')
  .catch(err => console.error('[lead-notify] failed:', err))
```
Not awaited / failure-tolerant: the lead is already saved and the visitor already got their confirmation; a notification failure must never break the response.

(`bot` is already fetched in the handler via `getBotById(botId)`, which now returns `user_id`.)

## Testing: `tests/lead-notify.test.ts`
Mock Supabase admin (`auth.admin.getUserById`) and Resend:
- Sends an email to the owner's looked-up address with the lead email in the subject and the message in the body.
- When `getUserById` returns no user/email, it does not call Resend (returns silently).
- When Resend returns an error, `notifyOwnerOfLead` throws (so the caller's catch logs it).

Existing 50 tests remain green; this adds 3.

## Error Handling
- Owner notification is best-effort and fire-and-forget at the call site — never blocks or fails lead capture.
- Missing owner email → silent no-op.

## Out of Scope
- Digest/batching of leads (one email per lead for now).
- Customizable notification templates.
- Notifying via channels other than email.

## Environment
No new env vars. Reuses RESEND_API_KEY, WAITLIST_FROM (optional), PUBLIC_URL.
