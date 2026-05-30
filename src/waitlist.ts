import { Resend } from 'resend'
import 'dotenv/config'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'
const OWNER = process.env.WAITLIST_OWNER ?? 'grkucker@gmail.com'

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export async function addToWaitlist(email: string): Promise<{ ok: true }> {
  if (!email || !isValidEmail(email)) {
    throw new Error('Please enter a valid email address.')
  }

  const resend = new Resend(process.env.RESEND_API_KEY)

  // Notify the owner of the new signup. This is the primary action — it must succeed.
  const { error } = await resend.emails.send({
    from: FROM,
    to: OWNER,
    subject: `New Nexara waitlist signup: ${email}`,
    html: `<p>New waitlist signup:</p><p><strong>${email}</strong></p><p>Signed up at ${new Date().toISOString()}</p>`,
  })
  if (error) throw new Error(error.message)

  // Best-effort confirmation to the visitor. Resend test addresses can only send to the
  // account owner, so this may fail until a domain is verified — don't fail the signup if so.
  try {
    await resend.emails.send({
      from: FROM,
      to: email,
      subject: "You're on the Nexara waitlist 🎉",
      html: `<p>Thanks for joining the Nexara waitlist!</p><p>We'll email you the moment early access opens. In the meantime, you can try the live agents here: <a href="https://nexara-agents-production.up.railway.app/app">Try Nexara →</a></p><p>— The Nexara team</p>`,
    })
  } catch {
    // ignore — owner has already been notified
  }

  return { ok: true }
}
