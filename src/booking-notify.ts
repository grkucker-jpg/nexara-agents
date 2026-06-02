import { Resend } from 'resend'
import 'dotenv/config'
import { getSupabaseAdmin } from './supabase'
import { getBotById } from './bots'
import { getAvailability } from './scheduling'
import { buildIcsInvite, buildIcsInvites } from './ics'
import { escapeHtml } from './html-escape'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function baseUrl(): string {
  return process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
}

// Pull the bare email address out of a "Name <email>" FROM header.
function organizerAddress(): string {
  const m = FROM.match(/<([^>]+)>/)
  return (m?.[1] ?? FROM).trim() || 'onboarding@resend.dev'
}

export async function notifyBooking(
  botId: string,
  bookingId: string,
  startISO: string,
  whenLabel: string,
  visitorEmail: string,
  visitorName: string,
  note: string
): Promise<void> {
  const bot = await getBotById(botId)
  const bizName = bot?.name ?? 'the team'
  const resend = new Resend(process.env.RESEND_API_KEY)

  const avail = await getAvailability(botId).catch(() => null)
  const duration = avail?.slot_minutes ?? 30
  const sendInvites = avail?.send_invites ?? true
  const organizer = organizerAddress()
  const uid = bookingId + '@nexara'
  // escaped for safe embedding in the HTML email bodies (subjects/ICS handled separately)
  const eName = escapeHtml(visitorName)
  const eEmail = escapeHtml(visitorEmail)
  const eNote = escapeHtml(note)
  const eBiz = escapeHtml(bizName)

  // Build a per-recipient invitation (METHOD:REQUEST) so the recipient's calendar
  // auto-adds it (or offers one-tap RSVP) rather than a generic "add to calendar".
  function inviteFor(attendeeEmail: string) {
    if (!sendInvites) return null
    const ics = buildIcsInvite({
      uid,
      startISO,
      durationMinutes: duration,
      summary: `Appointment with ${bizName}`,
      description: `Appointment with ${bizName}\nWhen: ${whenLabel}\nVisitor: ${visitorName} (${visitorEmail})${note ? '\nNote: ' + note : ''}\nBooked via Nexara.`,
      organizerEmail: organizer,
      attendeeEmail,
    })
    return {
      filename: 'invite.ics',
      content: Buffer.from(ics).toString('base64'),
      contentType: 'text/calendar; method=REQUEST; charset=utf-8',
    }
  }

  const visitorLine = sendInvites
    ? `<p>📅 This invite should add to your calendar automatically. If your email shows <strong>Yes / Maybe / No</strong> buttons, tap <strong>Yes</strong> to confirm and lock it onto your calendar.</p>`
    : `<p>We've saved your appointment.</p>`
  const ownerLine = sendInvites
    ? `<p>📅 This invite should add to your calendar automatically. If your email shows <strong>Yes / Maybe / No</strong> buttons, tap <strong>Yes</strong> to add it.</p>`
    : ``

  const visitorInvite = inviteFor(visitorEmail)
  let r = await resend.emails.send({
    from: FROM,
    to: visitorEmail,
    subject: `Your appointment with ${bizName} is confirmed`,
    html: `<p>Hi ${eName},</p><p>Your appointment with <strong>${eBiz}</strong> is confirmed for:</p><p><strong>${whenLabel}</strong></p>${visitorLine}<p>See you then!</p>`,
    ...(visitorInvite ? { attachments: [visitorInvite] } : {}),
  })
  if (r.error) throw new Error(r.error.message)

  if (bot?.user_id) {
    const { data } = await getSupabaseAdmin().auth.admin.getUserById(bot.user_id)
    const ownerEmail = data?.user?.email
    if (ownerEmail) {
      const ownerInvite = inviteFor(ownerEmail)
      r = await resend.emails.send({
        from: FROM,
        to: ownerEmail,
        subject: `New booking: ${visitorName} — ${whenLabel}`,
        html: `<p>New appointment booked via your Nexara bot:</p><p><strong>${eName}</strong> (${eEmail})</p><p><strong>When:</strong> ${whenLabel}</p><p><strong>Note:</strong> ${eNote || '(none)'}</p>${ownerLine}<p><a href="${baseUrl()}/dashboard">View in your dashboard →</a></p>`,
        ...(ownerInvite ? { attachments: [ownerInvite] } : {}),
      })
      if (r.error) throw new Error(r.error.message)
    }
  }
}

// Multi-date confirmation: one email to the visitor and one to the owner, each
// listing all booked dates, with a single .ics carrying every event.
export async function notifyBookings(
  botId: string,
  bookings: { id: string; start: string; label: string }[],
  visitorEmail: string,
  visitorName: string,
  note: string
): Promise<void> {
  if (!bookings.length) return
  const bot = await getBotById(botId)
  const bizName = bot?.name ?? 'the team'
  const resend = new Resend(process.env.RESEND_API_KEY)
  const avail = await getAvailability(botId).catch(() => null)
  const duration = avail?.slot_minutes ?? 30
  const sendInvites = avail?.send_invites ?? true
  const organizer = organizerAddress()
  const eName = escapeHtml(visitorName)
  const eEmail = escapeHtml(visitorEmail)
  const eNote = escapeHtml(note)
  const eBiz = escapeHtml(bizName)
  const datesList = '<ul>' + bookings.map(b => `<li><strong>${escapeHtml(b.label)}</strong></li>`).join('') + '</ul>'

  function inviteFor(attendeeEmail: string) {
    if (!sendInvites) return null
    const ics = buildIcsInvites(
      bookings.map(b => ({
        uid: b.id + '@nexara',
        startISO: b.start,
        durationMinutes: duration,
        summary: `Appointment with ${bizName}`,
        description: `Appointment with ${bizName}\nWhen: ${b.label}\nVisitor: ${visitorName} (${visitorEmail})${note ? '\nNote: ' + note : ''}\nBooked via Nexara.`,
      })),
      organizer,
      attendeeEmail
    )
    return { filename: 'invites.ics', content: Buffer.from(ics).toString('base64'), contentType: 'text/calendar; method=REQUEST; charset=utf-8' }
  }

  const inviteLine = sendInvites
    ? `<p>📅 These should add to your calendar automatically. If your email shows <strong>Yes / Maybe / No</strong> buttons, tap <strong>Yes</strong> to confirm.</p>`
    : ``

  const visitorInvite = inviteFor(visitorEmail)
  let r = await resend.emails.send({
    from: FROM,
    to: visitorEmail,
    subject: `Your appointments with ${bizName} are confirmed`,
    html: `<p>Hi ${eName},</p><p>Your appointments with <strong>${eBiz}</strong> are confirmed for:</p>${datesList}${inviteLine}<p>See you then!</p>`,
    ...(visitorInvite ? { attachments: [visitorInvite] } : {}),
  })
  if (r.error) throw new Error(r.error.message)

  if (bot?.user_id) {
    const { data } = await getSupabaseAdmin().auth.admin.getUserById(bot.user_id)
    const ownerEmail = data?.user?.email
    if (ownerEmail) {
      const ownerInvite = inviteFor(ownerEmail)
      r = await resend.emails.send({
        from: FROM,
        to: ownerEmail,
        subject: `New booking: ${visitorName} (${bookings.length} dates)`,
        html: `<p>New multi-date booking via your Nexara bot:</p><p><strong>${eName}</strong> (${eEmail})</p><p><strong>Dates:</strong></p>${datesList}<p><strong>Note:</strong> ${eNote || '(none)'}</p>${inviteLine}<p><a href="${baseUrl()}/dashboard">View in your dashboard →</a></p>`,
        ...(ownerInvite ? { attachments: [ownerInvite] } : {}),
      })
      if (r.error) throw new Error(r.error.message)
    }
  }
}
