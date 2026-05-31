import { Resend } from 'resend'
import 'dotenv/config'
import { getSupabaseAdmin } from './supabase'
import type { Bot } from './bots'
import { createGroqClient } from './groq'

const FROM = process.env.WAITLIST_FROM ?? 'Nexara <onboarding@resend.dev>'

export async function draftFollowupEmail(botName: string, knowledge: string, leadMessage: string): Promise<string> {
  const system = `You are writing a short, friendly follow-up EMAIL on behalf of "${botName}" to a website visitor who just left their email. Use ONLY the KNOWLEDGE below to answer their question. If it isn't covered (or there's no question), warmly acknowledge and say someone from the team will follow up shortly. Under ~120 words, no subject line, no placeholders/brackets, sign off as ${botName}. Never invent facts.

KNOWLEDGE:
${knowledge || '(no knowledge provided yet)'}`
  const userMsg = leadMessage ? `Visitor's message: ${leadMessage}` : 'The visitor left their email but no specific question.'
  const client = createGroqClient()
  const res = await client.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'system', content: system }, { role: 'user', content: userMsg }],
    max_tokens: 400,
  })
  return res.choices[0].message.content ?? ''
}

// Best-effort: AI-draft + email the lead. Caller does NOT await. Gated on bot.auto_followup.
export async function sendLeadFollowup(bot: Bot, leadEmail: string, leadMessage: string): Promise<void> {
  if (!bot.auto_followup) return
  const body = await draftFollowupEmail(bot.name, bot.knowledge, leadMessage)
  if (!body.trim()) return
  const { data } = await getSupabaseAdmin().auth.admin.getUserById(bot.user_id)
  const ownerEmail = data?.user?.email
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({
    from: FROM,
    to: leadEmail,
    ...(ownerEmail ? { reply_to: ownerEmail } : {}),
    subject: `Thanks for reaching out to ${bot.name}`,
    html: `<p>${body.replace(/\n/g, '<br>')}</p>`,
  })
  if (error) throw new Error(error.message)
}
