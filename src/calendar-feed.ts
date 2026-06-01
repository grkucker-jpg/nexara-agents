import { createHmac, timingSafeEqual } from 'crypto'
import 'dotenv/config'

// Secret feed token for an owner's calendar subscription. Derived (not stored) as an
// HMAC of the bot id with the server's service-role key, so it's unguessable and needs no DB column.
function secret(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY must be set for calendar tokens')
  return key
}

export function calendarToken(botId: string): string {
  return createHmac('sha256', secret()).update(botId).digest('hex').slice(0, 32)
}

export function verifyCalendarToken(botId: string, token: string): boolean {
  if (!botId || !token) return false
  // constant-time comparison to avoid leaking the token via timing
  const a = Buffer.from(calendarToken(botId))
  const b = Buffer.from(token)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
