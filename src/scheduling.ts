import { getSupabaseAdmin } from './supabase'
import { DateTime } from 'luxon'

export interface Availability {
  enabled: boolean
  timezone: string
  days: number[]
  open_time: string
  close_time: string
  slot_minutes: number
  window_days: number
}

export interface Slot {
  start: string // UTC ISO
  label: string // formatted in the business timezone
}

const COLS = 'enabled, timezone, days, open_time, close_time, slot_minutes, window_days'

export async function getAvailability(botId: string): Promise<Availability | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('availability')
    .select(COLS)
    .eq('bot_id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as Availability
}

export async function upsertAvailability(botId: string, a: Availability): Promise<Availability> {
  const { data, error } = await getSupabaseAdmin()
    .from('availability')
    .upsert(
      {
        bot_id: botId,
        enabled: a.enabled,
        timezone: a.timezone,
        days: a.days,
        open_time: a.open_time,
        close_time: a.close_time,
        slot_minutes: a.slot_minutes,
        window_days: a.window_days,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'bot_id' }
    )
    .select(COLS)
    .single()
  if (error) throw new Error(error.message)
  return data as Availability
}
