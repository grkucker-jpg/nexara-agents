import { Resend } from 'resend'
import 'dotenv/config'
import type { WebsiteOrder } from './website-orders'
import { escapeHtml } from './html-escape'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

function operatorEmail(): string {
  return process.env.ORDERS_EMAIL ?? 'grkucker@gmail.com'
}

export async function notifyWebsiteOrder(order: WebsiteOrder): Promise<void> {
  const resend = new Resend(process.env.RESEND_API_KEY)
  const price = '$' + Math.round(order.amount_cents / 100)
  const eName = escapeHtml(order.customer_name)
  const eEmail = escapeHtml(order.customer_email)
  const eBiz = escapeHtml(order.business_name || '')

  let r = await resend.emails.send({
    from: FROM,
    to: operatorEmail(),
    subject: `New website order — ${order.customer_name} (${price})`,
    html: `<p>New Custom Website order:</p>`
      + `<p><strong>${eName}</strong> (${eEmail})</p>`
      + `<p><strong>Business:</strong> ${eBiz || '(none)'}</p>`
      + `<p><strong>Paid:</strong> ${price}</p>`
      + `<p><strong>Wants AI agent:</strong> ${order.wants_agent ? 'Yes — set up Pro after launch' : 'No'}</p>`
      + `<p><strong>Brief:</strong></p><p>${escapeHtml(order.brief).replace(/\n/g, '<br>')}</p>`,
  })
  if (r.error) throw new Error(r.error.message)

  r = await resend.emails.send({
    from: FROM,
    to: order.customer_email,
    subject: `Your Custom Website order is confirmed`,
    html: `<p>Hi ${eName},</p>`
      + `<p>Thanks — your payment of ${price} was received and your Custom Website is booked.</p>`
      + `<p>I'll be in touch shortly to kick off your project.</p>`
      + (order.wants_agent ? `<p>You also asked about the AI support agent — I'll set that up once your site is live.</p>` : ``)
      + `<p>— Nexara</p>`,
  })
  if (r.error) throw new Error(r.error.message)
}
