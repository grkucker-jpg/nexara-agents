# Nexara Trust Layer — Design Spec
**Date:** 2026-05-30
**Status:** Approved

## Overview

Add the legitimacy/trust layer that makes Nexara look like a real business and covers the basics of collecting data: a Privacy Policy page, a Terms of Service page, and a "Powered by Nexara" link on every embedded widget (free marketing). The custom domain (part of the original "#2" item) is deferred until a payment method is available.

## Components

### 1. Privacy Policy — `public/privacy.html`, served at `/privacy`
Static page, Nexara dark styling (matches existing pages). Content covers:
- What is collected: account email (via Supabase Auth), bot knowledge text, visitor chat messages sent to the bot, captured lead emails.
- How it's used: to operate the support bot, answer visitor questions, deliver leads to the business owner.
- Third-party processors: Supabase (database/auth), Groq (AI inference), Stripe (payments), Resend (email).
- Retention + deletion: data kept until the account/bot is deleted; contact to request deletion.
- Contact email: grkucker@gmail.com.
- "Last updated" date.

### 2. Terms of Service — `public/terms.html`, served at `/terms`
Static page, same styling. Content covers:
- Acceptable use (no illegal/abusive content in bot knowledge or chats).
- Subscription & billing: Free and Pro ($49/mo) plans, billed monthly via Stripe, cancel anytime, no refunds for partial months.
- Service provided "as is", no warranty.
- Limitation of liability.
- Termination (either party).
- Contact email.
- "Last updated" date.

### 3. "Powered by Nexara" link — `public/widget.js`
A small, subtle link rendered at the bottom of the chat window (inside the widget panel footer area), reading "⚡ Powered by Nexara", linking to `${ORIGIN}/demo` and opening in a new tab. Shows on **all** widgets regardless of plan (removing it is a future paid perk). Styled to be unobtrusive (small, muted) and scoped under the widget's `#nx-` styles so it never clashes with the host site.

### 4. Wire up links — `src/server.ts` + `public/index.html`
- `src/server.ts`: add `app.get('/privacy', ...)` and `app.get('/terms', ...)` serving the two new files (same pattern as `/demo`).
- `public/index.html`: the footer already has "Privacy" and "Terms" anchors pointing to `#`; point them to `/privacy` and `/terms`.

## Out of Scope / Deferred
- Custom domain (needs a payment method; revisit later).
- Cookie consent banner (the widget sets no tracking cookies; not needed for v1).
- GDPR data-export tooling, DPA documents (later, if selling to EU enterprises).

## Testing / Verification
- No new unit-testable modules. Existing 50 tests must remain green (server route additions must not break the build / tsc).
- Verification is structural: `/privacy` and `/terms` return 200 and contain their headings; the widget renders a "Powered by Nexara" link; landing-page footer links point to `/privacy` and `/terms`.

## Legal Caveat (internal note, not shown on the pages)
These pages are standard, reasonable starter documents — not legal advice. Before operating at scale / taking significant real revenue, have a professional review them. Having them now is materially better than nothing and is expected by prospective customers.
