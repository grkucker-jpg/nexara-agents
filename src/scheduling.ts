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

const MAX_SLOTS = 60

function timeParts(hhmm: string): { hour: number; minute: number } {
  const [h, m] = hhmm.split(':').map(Number)
  return { hour: h, minute: m }
}

export async function getAvailableSlots(
  botId: string
): Promise<{ enabled: boolean; timezone: string; slots: Slot[] }> {
  const avail = await getAvailability(botId)
  if (!avail || !avail.enabled) return { enabled: false, timezone: avail?.timezone ?? '', slots: [] }

  const zone = avail.timezone
  const open = timeParts(avail.open_time)
  const close = timeParts(avail.close_time)
  const now = DateTime.now().setZone(zone)
  const closeMinutes = close.hour * 60 + close.minute

  const { data: bookedRows, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('slot_start')
    .eq('bot_id', botId)
    .eq('status', 'booked')
    .gte('slot_start', DateTime.now().toUTC().toISO())
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  const booked = new Set(
    (bookedRows ?? []).map((r: { slot_start: string }) => DateTime.fromISO(r.slot_start, { zone: 'utc' }).toUTC().toISO())
  )

  const slots: Slot[] = []
  for (let d = 0; d < avail.window_days && slots.length < MAX_SLOTS; d++) {
    const day = now.plus({ days: d })
    if (!avail.days.includes(day.weekday)) continue
    let minutes = open.hour * 60 + open.minute
    while (minutes + avail.slot_minutes <= closeMinutes && slots.length < MAX_SLOTS) {
      const slotLocal = day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0, millisecond: 0 })
      const slotUtc = slotLocal.toUTC()
      const iso = slotUtc.toISO()
      minutes += avail.slot_minutes
      if (!iso) continue
      if (slotUtc <= DateTime.now().toUTC()) continue
      if (booked.has(iso)) continue
      slots.push({ start: iso, label: slotLocal.toFormat("ccc, LLL d · h:mm a") })
    }
  }
  return { enabled: true, timezone: zone, slots }
}

export async function createBooking(
  botId: string,
  startISO: string,
  name: string,
  email: string,
  note: string
): Promise<{ ok: true } | { error: string }> {
  const when = DateTime.fromISO(startISO, { zone: 'utc' })
  if (!when.isValid) return { error: 'That time isn’t available.' }

  const { slots } = await getAvailableSlots(botId)
  const match = slots.find(s => s.start === when.toUTC().toISO())
  if (!match) return { error: 'That time isn’t available.' }

  const { error } = await getSupabaseAdmin()
    .from('bookings')
    .insert({ bot_id: botId, slot_start: when.toUTC().toISO(), visitor_name: name, visitor_email: email, note })
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      return { error: 'That slot was just taken — please pick another.' }
    }
    throw new Error((error as { message?: string }).message ?? 'booking failed')
  }
  return { ok: true }
}

export interface BookingRow {
  id: string; slot_start: string; visitor_name: string; visitor_email: string; note: string
}

export async function getBookings(botId: string): Promise<BookingRow[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('id, slot_start, visitor_name, visitor_email, note')
    .eq('bot_id', botId)
    .eq('status', 'booked')
    .gte('slot_start', new Date().toISOString())
    .order('slot_start', { ascending: true })
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  return (data ?? []) as BookingRow[]
}
