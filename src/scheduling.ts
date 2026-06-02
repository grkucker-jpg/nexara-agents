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
  send_invites: boolean
  multi_day: boolean
}

export interface Slot {
  start: string // UTC ISO
  label: string // formatted in the business timezone
}

const COLS = 'enabled, timezone, days, open_time, close_time, slot_minutes, window_days, send_invites, multi_day'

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
        send_invites: a.send_invites,
        multi_day: a.multi_day,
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

// Generate the open slots for a single day (in the business tz), pushing into `out`.
function pushSlotsForDay(
  day: DateTime,
  avail: Availability,
  openMinutes: number,
  closeMinutes: number,
  booked: Set<string | null>,
  nowUtc: DateTime,
  out: Slot[]
): void {
  if (!avail.days.includes(day.weekday)) return // luxon weekday: 1=Mon..7=Sun
  let minutes = openMinutes
  while (minutes + avail.slot_minutes <= closeMinutes && out.length < MAX_SLOTS) {
    const slotLocal = day.set({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0, millisecond: 0 })
    const slotUtc = slotLocal.toUTC()
    const iso = slotUtc.toISO()
    minutes += avail.slot_minutes
    if (!iso) continue
    if (slotUtc <= nowUtc) continue
    if (booked.has(iso)) continue
    out.push({ start: iso, label: slotLocal.toFormat("ccc, LLL d · h:mm a") })
  }
}

// Available slots. With no `dateStr`, returns the next window of open slots (capped).
// With `dateStr` (YYYY-MM-DD, interpreted in the business tz), returns open slots for just that date.
export async function getAvailableSlots(
  botId: string,
  dateStr?: string
): Promise<{ enabled: boolean; timezone: string; slots: Slot[] }> {
  const avail = await getAvailability(botId)
  if (!avail || !avail.enabled) return { enabled: false, timezone: avail?.timezone ?? '', slots: [] }

  const zone = avail.timezone
  const open = timeParts(avail.open_time)
  const close = timeParts(avail.close_time)
  const openMinutes = open.hour * 60 + open.minute
  const closeMinutes = close.hour * 60 + close.minute
  const now = DateTime.now().setZone(zone)
  const nowUtc = DateTime.now().toUTC()

  const { data: bookedRows, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('slot_start')
    .eq('bot_id', botId)
    .eq('status', 'booked')
    .gte('slot_start', nowUtc.toISO())
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  const booked = new Set(
    (bookedRows ?? []).map((r: { slot_start: string }) => DateTime.fromISO(r.slot_start, { zone: 'utc' }).toUTC().toISO())
  )

  const slots: Slot[] = []
  if (dateStr) {
    const day = DateTime.fromISO(dateStr, { zone })
    if (day.isValid) {
      const dayDiff = Math.floor(day.startOf('day').diff(now.startOf('day'), 'days').days)
      if (dayDiff >= 0 && dayDiff < avail.window_days) {
        pushSlotsForDay(day, avail, openMinutes, closeMinutes, booked, nowUtc, slots)
      }
    }
  } else {
    for (let d = 0; d < avail.window_days && slots.length < MAX_SLOTS; d++) {
      pushSlotsForDay(now.plus({ days: d }), avail, openMinutes, closeMinutes, booked, nowUtc, slots)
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
): Promise<{ ok: true; id: string } | { error: string }> {
  const when = DateTime.fromISO(startISO, { zone: 'utc' })
  if (!when.isValid) return { error: 'That time isn’t available.' }

  const { slots } = await getAvailableSlots(botId)
  const match = slots.find(s => s.start === when.toUTC().toISO())
  if (!match) return { error: 'That time isn’t available.' }

  const { data, error } = await getSupabaseAdmin()
    .from('bookings')
    .insert({ bot_id: botId, slot_start: when.toUTC().toISO(), visitor_name: name, visitor_email: email, note })
    .select('id')
    .single()
  if (error) {
    if ((error as { code?: string }).code === '23505') {
      return { error: 'That slot was just taken — please pick another.' }
    }
    throw new Error((error as { message?: string }).message ?? 'booking failed')
  }
  return { ok: true, id: (data as { id: string }).id }
}

// Book several slots in one go (best-effort): each slot is booked independently
// via the race-safe createBooking; a conflict on one slot lands in `failed`
// without affecting the others. De-duplicates and caps at 6 slots.
export async function createBookings(
  botId: string,
  startsISO: string[],
  name: string,
  email: string,
  note: string
): Promise<{ booked: { id: string; start: string }[]; failed: { start: string; error: string }[] }> {
  const unique = Array.from(new Set(startsISO)).slice(0, 6)
  const booked: { id: string; start: string }[] = []
  const failed: { start: string; error: string }[] = []
  for (const start of unique) {
    const r = await createBooking(botId, start, name, email, note)
    if ('error' in r) failed.push({ start, error: r.error })
    else booked.push({ id: r.id, start })
  }
  return { booked, failed }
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

// Bookings for the calendar feed: recent history (last 60 days) + all upcoming.
export async function getBookingsForFeed(botId: string): Promise<BookingRow[]> {
  const since = new Date(Date.now() - 60 * 86400000).toISOString()
  const { data, error } = await getSupabaseAdmin()
    .from('bookings')
    .select('id, slot_start, visitor_name, visitor_email, note')
    .eq('bot_id', botId)
    .eq('status', 'booked')
    .gte('slot_start', since)
    .order('slot_start', { ascending: true })
  if (error) throw new Error((error as { message?: string }).message ?? 'bookings query failed')
  return (data ?? []) as BookingRow[]
}
