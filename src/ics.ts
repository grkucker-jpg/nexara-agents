import { DateTime } from 'luxon'

export interface IcsEvent {
  startISO: string
  durationMinutes: number
  summary: string
  description: string
}

function fmt(dt: DateTime): string {
  return dt.toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'")
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

// One VEVENT block (lines). `uid` optional — a random one is generated if absent.
function vevent(ev: IcsEvent & { uid?: string }): string[] {
  const start = DateTime.fromISO(ev.startISO, { zone: 'utc' })
  const end = start.plus({ minutes: ev.durationMinutes })
  const uid = ev.uid ?? ('nx-' + start.toMillis() + '-' + Math.random().toString(36).slice(2, 10) + '@nexara')
  return [
    'BEGIN:VEVENT',
    'UID:' + uid,
    'DTSTAMP:' + fmt(DateTime.utc()),
    'DTSTART:' + fmt(start),
    'DTEND:' + fmt(end),
    'SUMMARY:' + escapeText(ev.summary),
    'DESCRIPTION:' + escapeText(ev.description),
    'END:VEVENT',
  ]
}

function wrapCalendar(eventBlocks: string[][]): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nexara//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...eventBlocks.flat(),
    'END:VCALENDAR',
  ].join('\r\n')
}

// Build a minimal valid iCalendar (.ics) string for a single appointment.
export function buildIcs(ev: IcsEvent): string {
  return wrapCalendar([vevent(ev)])
}

// Build a calendar feed containing many appointments, each with a stable UID.
export function buildIcsCalendar(events: (IcsEvent & { uid: string })[]): string {
  return wrapCalendar(events.map(e => vevent(e)))
}
