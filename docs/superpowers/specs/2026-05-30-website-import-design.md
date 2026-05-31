# Nexara — Import Knowledge from Website — Design Spec
**Date:** 2026-05-30
**Status:** Approved
**Part of:** Polish sub-project 4 of 4 (1 ✅ lead-notify, 2 ✅ widget customization, 3 ✅ Business tier)

## Overview

Let a bot owner populate their knowledge base by entering their website URL instead of pasting text. Nexara does a light same-domain crawl, extracts the page text, and fills the dashboard Knowledge box for the owner to review and save. Import never auto-saves — the owner stays in control.

## New Module: `src/crawl.ts`

`crawlSite(startUrl: string, maxPages?: number): Promise<string>` (default maxPages = 6)
1. Validate `startUrl` — must parse as an `http:`/`https:` URL, else throw `'Please enter a valid http(s) URL.'`
2. Fetch the start page with an 8s timeout (AbortController). If not OK or `content-type` isn't HTML, throw `'Could not load that page.'`
3. Parse HTML with **cheerio**:
   - Remove `script, style, noscript, svg, nav, footer, header` elements.
   - Extract text from `body`, collapse runs of whitespace/newlines to single spaces / tidy newlines.
4. Collect same-domain links: from `<a href>`, resolve to absolute via the page URL, keep only same-hostname `http(s)` links, drop fragments/query-only dupes, drop `mailto:`/`tel:`/obvious file links (`.pdf .jpg .png .zip .mp4` etc.), dedupe, exclude the start URL.
5. Fetch up to `maxPages - 1` of those links (same 8s timeout each); extract text from each; silently skip any that fail or aren't HTML.
6. Concatenate page texts (each prefixed with its URL on its own line), then **truncate the combined result to 12,000 chars**. Return it.

A helper `extractText(html)` and `extractLinks(html, baseUrl)` keep parsing testable.

## Server: `src/server.ts`

`POST /api/crawl` (requireAuth):
- Body `{ url }`. If not a non-empty string → 400 `{ error: 'url is required' }`.
- `try { const text = await crawlSite(url); res.json({ text }) }`
- On thrown error → 400 `{ error: <message> }` (validation/fetch failures are user-facing).

## Dashboard: `public/dashboard.html`

In the Configure card, above the Knowledge textarea, add:
- A URL `<input id="import-url" placeholder="https://yourwebsite.com">` and an **Import** button (`id="import-btn"`).
- On click: POST `/api/crawl` with `{ url }` + auth header. While running, button shows "Importing…".
  - Success → set the Knowledge textarea value to the returned `text`; show status "Imported ~N characters — review and Save".
  - Error → show the error message in red.
- The existing Save flow is unchanged; the owner reviews the imported text and clicks **Save bot**.

## Dependencies
Add `cheerio` (`npm install cheerio`).

## Testing: `tests/crawl.test.ts` (mock global `fetch`)
- Extracts visible text from the start page (strips script/style/nav).
- Follows a same-domain link found on the start page and includes its text.
- Skips external-domain links (does not fetch them).
- Caps total fetched pages at `maxPages`.
- Truncates combined output to 12,000 chars.
- Skips a linked page whose fetch fails (still returns start-page text).
- Throws on an invalid URL; throws if the start page fetch fails.

Existing 57 tests remain green; this adds ~7.

## Error Handling
- Invalid URL or unreachable start page → surfaced to the owner (400 with message).
- Individual linked-page failures → skipped silently (best-effort).
- Per-request 8s timeout prevents hangs on slow sites.
- Output capped at 12,000 chars to fit the AI prompt budget.

## Out of Scope
- Scheduled / automatic re-crawls (manual import only).
- JavaScript-rendered pages (we read static HTML only).
- Sitemap.xml parsing, robots.txt handling beyond same-domain limiting.

## Environment
No new env vars.
