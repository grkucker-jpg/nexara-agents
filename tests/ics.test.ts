import { describe, it, expect } from 'vitest'
import { buildIcs } from '../src/ics'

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
