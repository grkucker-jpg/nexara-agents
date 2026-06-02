import { DateTime } from 'luxon'

export interface IcsEvent {
  startISO: string
  durationMinutes: number
  summary: string
  description: string
  uid?: string
  organizerEmail?: string
  attendeeEmail?: string
  status?: string
}

function fmt(dt: DateTime): string {
  return dt.toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'")
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

// One VEVENT block (lines). `uid` optional — a random one is generated if absent.
function vevent(ev: IcsEvent): string[] {
  const start = DateTime.fromISO(ev.startISO, { zone: 'utc' })
  const end = start.plus({ minutes: ev.durationMinutes })
  const uid = ev.uid ?? ('nx-' + start.toMillis() + '-' + Math.random().toString(36).slice(2, 10) + '@nexara')
  const lines = [
    'BEGIN:VEVENT',
    'UID:' + uid,
    'DTSTAMP:' + fmt(DateTime.utc()),
    'DTSTART:' + fmt(start),
    'DTEND:' + fmt(end),
    'SUMMARY:' + escapeText(ev.summary),
    'DESCRIPTION:' + escapeText(ev.description),
  ]
  if (ev.organizerEmail) lines.push('ORGANIZER:mailto:' + ev.organizerEmail)
  if (ev.attendeeEmail) lines.push('ATTENDEE;RSVP=TRUE:mailto:' + ev.attendeeEmail)
  if (ev.status) lines.push('STATUS:' + ev.status)
  lines.push('END:VEVENT')
  return lines
}

function wrapCalendar(eventBlocks: string[][], method = 'PUBLISH'): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nexara//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:' + method,
    ...eventBlocks.flat(),
    'END:VCALENDAR',
  ].join('\r\n')
}

// Build a minimal valid iCalendar (.ics) string for a single appointment (PUBLISH).
export function buildIcs(ev: IcsEvent): string {
  return wrapCalendar([vevent(ev)])
}

// Build a calendar feed containing many appointments, each with a stable UID (PUBLISH).
export function buildIcsCalendar(events: (IcsEvent & { uid: string })[]): string {
  return wrapCalendar(events.map(e => vevent(e)))
}

// Build a single-event invitation (METHOD:REQUEST) that mail clients auto-add / RSVP.
export function buildIcsInvite(
  ev: IcsEvent & { uid: string; organizerEmail: string; attendeeEmail: string }
): string {
  return wrapCalendar([vevent({ ...ev, status: 'CONFIRMED' })], 'REQUEST')
}

// Build a multi-event invitation (METHOD:REQUEST) covering several booked slots in one .ics.
export function buildIcsInvites(
  events: (IcsEvent & { uid: string })[],
  organizerEmail: string,
  attendeeEmail: string
): string {
  return wrapCalendar(
    events.map(ev => vevent({ ...ev, status: 'CONFIRMED', organizerEmail, attendeeEmail })),
    'REQUEST'
  )
}
