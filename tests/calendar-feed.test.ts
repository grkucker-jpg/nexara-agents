import { describe, it, expect, beforeEach } from 'vitest'
import { calendarToken, verifyCalendarToken } from '../src/calendar-feed'

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret'
})

describe('calendarToken', () => {
  it('is deterministic for the same bot id', () => {
    expect(calendarToken('bot-1')).toBe(calendarToken('bot-1'))
  })
  it('differs between bots', () => {
    expect(calendarToken('bot-1')).not.toBe(calendarToken('bot-2'))
  })
  it('produces a 32-char hex token', () => {
    expect(calendarToken('bot-1')).toMatch(/^[0-9a-f]{32}$/)
  })
})

describe('verifyCalendarToken', () => {
  it('accepts the correct token', () => {
    expect(verifyCalendarToken('bot-1', calendarToken('bot-1'))).toBe(true)
  })
  it('rejects a wrong token', () => {
    expect(verifyCalendarToken('bot-1', 'deadbeef')).toBe(false)
  })
  it('rejects a token for a different bot', () => {
    expect(verifyCalendarToken('bot-1', calendarToken('bot-2'))).toBe(false)
  })
  it('rejects empty inputs', () => {
    expect(verifyCalendarToken('', '')).toBe(false)
  })
})
