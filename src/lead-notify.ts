import { Resend } from 'resend'
import 'dotenv/config'
import { getSupabaseAdmin } from './supabase'
import { escapeHtml } from './html-escape'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function baseUrl(): string {
  return process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
}

// Email the bot owner that a visitor left their contact details. Best-effort:
// the caller does not await this and tolerates failure (the lead is already saved).
export async function notifyOwnerOfLead(
  userId: string,
  leadEmail: string,
  message: string
): Promise<void> {
  const { data } = await getSupabaseAdmin().auth.admin.getUserById(userId)
  const ownerEmail = data?.user?.email
  if (!ownerEmail) return // nothing to notify

  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: FROM,
    to: ownerEmail,
    subject: `New lead from your Nexara bot: ${leadEmail}`,
    html: `<p>Your support bot just captured a new lead:</p>
<p><strong>Email:</strong> ${escapeHtml(leadEmail)}</p>
<p><strong>They asked:</strong> ${escapeHtml(message) || '(no message)'}</p>
<p><strong>When:</strong> ${new Date().toISOString()}</p>
<p><a href="${baseUrl()}/dashboard">View it in your dashboard →</a></p>`,
  })
  if (error) throw new Error(error.message)
}
