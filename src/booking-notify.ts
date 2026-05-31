import { Resend } from 'resend'
import 'dotenv/config'
import { getSupabaseAdmin } from './supabase'
import { getBotById } from './bots'
import { getAvailability } from './scheduling'
import { buildIcs } from './ics'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function baseUrl(): string {
  return process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
}

export async function notifyBooking(
  botId: string,
  startISO: string,
  whenLabel: string,
  visitorEmail: string,
  visitorName: string,
  note: string
): Promise<void> {
  const bot = await getBotById(botId)
  const bizName = bot?.name ?? 'the team'
  const resend = new Resend(process.env.RESEND_API_KEY)

  // Build a calendar invite (.ics) so both parties can one-click add it to any calendar.
  const avail = await getAvailability(botId).catch(() => null)
  const duration = avail?.slot_minutes ?? 30
  const ics = buildIcs({
    startISO,
    durationMinutes: duration,
    summary: `Appointment with ${bizName}`,
    description: `Booked via Nexara.\nVisitor: ${visitorName} (${visitorEmail})${note ? '\nNote: ' + note : ''}`,
  })
  const icsAttachment = { filename: 'appointment.ics', content: Buffer.from(ics).toString('base64') }

  let r = await resend.emails.send({
    from: FROM,
    to: visitorEmail,
    subject: `Your appointment with ${bizName} is confirmed`,
    html: `<p>Hi ${visitorName},</p><p>Your appointment with <strong>${bizName}</strong> is confirmed for:</p><p><strong>${whenLabel}</strong></p><p>A calendar invite is attached — open it to add this to your calendar.</p><p>See you then!</p>`,
    attachments: [icsAttachment],
  })
  if (r.error) throw new Error(r.error.message)

  if (bot?.user_id) {
    const { data } = await getSupabaseAdmin().auth.admin.getUserById(bot.user_id)
    const ownerEmail = data?.user?.email
    if (ownerEmail) {
      r = await resend.emails.send({
        from: FROM,
        to: ownerEmail,
        subject: `New booking: ${visitorName} — ${whenLabel}`,
        html: `<p>New appointment booked via your Nexara bot:</p><p><strong>${visitorName}</strong> (${visitorEmail})</p><p><strong>When:</strong> ${whenLabel}</p><p><strong>Note:</strong> ${note || '(none)'}</p><p>A calendar invite is attached — open it to add this to your calendar.</p><p><a href="${baseUrl()}/dashboard">View in your dashboard →</a></p>`,
        attachments: [icsAttachment],
      })
      if (r.error) throw new Error(r.error.message)
    }
  }
}
