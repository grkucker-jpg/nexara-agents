import { createHmac } from 'crypto'
import 'dotenv/config'

// Secret feed token for an owner's calendar subscription. Derived (not stored) as an
// HMAC of the bot id with the server's service-role key, so it's unguessable and needs no DB column.
function secret(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'nexara-fallback-secret'
}

export function calendarToken(botId: string): string {
  return createHmac('sha256', secret()).update(botId).digest('hex').slice(0, 32)
}

export function verifyCalendarToken(botId: string, token: string): boolean {
  if (!botId || !token) return false
  return calendarToken(botId) === token
}
