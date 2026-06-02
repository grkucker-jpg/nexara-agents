import { describe, it, expect } from 'vitest'
import { buildIcs, buildIcsCalendar, buildIcsInvite, buildIcsInvites } from '../src/ics'

describe('buildIcs', () => {
  it('builds a VEVENT with correct UTC DTSTART/DTEND and summary', () => {
    const ics = buildIcs({ startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30, summary: 'Appt', description: 'note' })
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('BEGIN:VEVENT')
    expect(ics).toContain('DTSTART:20260602T130000Z')
    expect(ics).toContain('DTEND:20260602T133000Z')
    expect(ics).toContain('SUMMARY:Appt')
    expect(ics).toContain('END:VCALENDAR')
  })

  it('adds the duration for the end time', () => {
    const ics = buildIcs({ startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 90, summary: 'X', description: '' })
    expect(ics).toContain('DTEND:20260602T143000Z')
  })

  it('escapes commas and semicolons in text fields', () => {
    const ics = buildIcs({ startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30, summary: 'A, B; C', description: '' })
    expect(ics).toContain('SUMMARY:A\\, B\\; C')
  })
})

describe('buildIcsCalendar', () => {
  it('wraps multiple events with their stable UIDs in one VCALENDAR', () => {
    const ics = buildIcsCalendar([
      { uid: 'b1@nexara', startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30, summary: 'Booking: Pat', description: 'pat@x.com' },
      { uid: 'b2@nexara', startISO: '2026-06-03T14:00:00.000Z', durationMinutes: 60, summary: 'Booking: Sam', description: 'sam@x.com' },
    ])
    expect(ics.match(/BEGIN:VCALENDAR/g)).toHaveLength(1)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).toContain('UID:b1@nexara')
    expect(ics).toContain('UID:b2@nexara')
    expect(ics).toContain('DTSTART:20260602T130000Z')
    expect(ics).toContain('DTEND:20260603T150000Z')
  })

  it('produces a valid empty calendar for no events', () => {
    const ics = buildIcsCalendar([])
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('END:VCALENDAR')
    expect(ics).not.toContain('BEGIN:VEVENT')
  })

  it('stays METHOD:PUBLISH (regression)', () => {
    expect(buildIcs({ startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30, summary: 'X', description: '' })).toContain('METHOD:PUBLISH')
    expect(buildIcsCalendar([])).toContain('METHOD:PUBLISH')
  })
})

describe('buildIcsInvite', () => {
  it('emits a REQUEST invitation with organizer, attendee, status and uid', () => {
    const ics = buildIcsInvite({
      uid: 'bk-1@nexara', startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30,
      summary: 'Appointment', description: 'note',
      organizerEmail: 'onboarding@resend.dev', attendeeEmail: 'visitor@x.com',
    })
    expect(ics).toContain('METHOD:REQUEST')
    expect(ics).toContain('UID:bk-1@nexara')
    expect(ics).toContain('ORGANIZER:mailto:onboarding@resend.dev')
    expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:visitor@x.com')
    expect(ics).toContain('STATUS:CONFIRMED')
  })
})

describe('buildIcsInvites', () => {
  it('emits one REQUEST calendar with a VEVENT per booked slot', () => {
    const ics = buildIcsInvites([
      { uid: 'a@nexara', startISO: '2026-06-02T13:00:00.000Z', durationMinutes: 30, summary: 'Visit 1', description: '' },
      { uid: 'b@nexara', startISO: '2026-06-04T13:00:00.000Z', durationMinutes: 30, summary: 'Visit 2', description: '' },
    ], 'onboarding@resend.dev', 'visitor@x.com')
    expect(ics.match(/METHOD:REQUEST/g)).toHaveLength(1)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).toContain('UID:a@nexara')
    expect(ics).toContain('UID:b@nexara')
    expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:visitor@x.com')
    expect(ics).toContain('STATUS:CONFIRMED')
  })
})
