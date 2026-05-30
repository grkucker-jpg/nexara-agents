import { Resend } from 'resend'
import 'dotenv/config'
import type { Tool } from '../engine/workflow'

interface EmailSendInput {
  to: string
  subject: string
  body: string
  from?: string
}

export function createEmailTool(client?: Resend): Tool {
  const resend = client ?? new Resend(process.env.RESEND_API_KEY)
  const defaultFrom = process.env.EMAIL_FROM ?? 'nexara@example.com'

  return {
    name: 'email_send',
    description: 'Send an email to a recipient.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Recipient email address' },
        subject: { type: 'string', description: 'Email subject line' },
        body: { type: 'string', description: 'Email body — HTML or plain text' },
        from: { type: 'string', description: 'Sender address (optional, uses default if omitted)' },
      },
      required: ['to', 'subject', 'body'],
    },
    async execute(rawInput: unknown) {
      const { to, subject, body, from = defaultFrom } = rawInput as EmailSendInput
      const { data, error } = await resend.emails.send({
        from,
        to,
        subject,
        html: body,
      })
      if (error) throw new Error(error.message)
      return { ok: true, id: data?.id }
    },
  }
}
