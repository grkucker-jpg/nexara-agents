import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreate = vi.fn()
vi.mock('../src/groq', () => ({
  createGroqClient: () => ({ chat: { completions: { create: mockCreate } } }),
}))

const mockGetUserById = vi.fn()
vi.mock('../src/supabase', () => ({
  getSupabaseAdmin: () => ({ auth: { admin: { getUserById: mockGetUserById } } }),
}))

const mockSend = vi.fn()
vi.mock('resend', () => ({ Resend: vi.fn().mockImplementation(() => ({ emails: { send: mockSend } })) }))

import { sendLeadFollowup } from '../src/lead-followup'
import type { Bot } from '../src/bots'

const BOT: Bot = {
  id: 'bot-1', name: 'Pampered Paw', knowledge: 'Hours: 9-5 Mon-Fri.', user_id: 'user-1',
  accent_color: '#7C3AED', header_text: 'Chat', auto_followup: true, greeting: 'Hi!',
  phone: '', contact_email: '', suggested_questions: '', theme: 'auto',
}

beforeEach(() => {
  vi.clearAllMocks()
  mockCreate.mockResolvedValue({ choices: [{ message: { content: 'Hi! We are open 9-5 Mon-Fri.\n— Pampered Paw' } }] })
  mockGetUserById.mockResolvedValue({ data: { user: { email: 'owner@biz.com' } }, error: null })
  mockSend.mockResolvedValue({ data: { id: 'm' }, error: null })
})

describe('sendLeadFollowup', () => {
  it('drafts with the knowledge and emails the lead with reply_to = owner', async () => {
    await sendLeadFollowup(BOT, 'visitor@x.com', 'What are your hours?')
    const sys = mockCreate.mock.calls[0][0].messages.find((m: any) => m.role === 'system')
    expect(sys.content).toContain('Hours: 9-5 Mon-Fri.')
    const arg = mockSend.mock.calls[0][0]
    expect(arg.to).toBe('visitor@x.com')
    expect(arg.replyTo).toBe('owner@biz.com')
    expect(arg.subject).toContain('Pampered Paw')
    expect(arg.html).toContain('open 9-5')
  })

  it('does nothing when auto_followup is off', async () => {
    await sendLeadFollowup({ ...BOT, auto_followup: false }, 'visitor@x.com', 'hi')
    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('does not send when the draft is empty', async () => {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content: '   ' } }] })
    await sendLeadFollowup(BOT, 'visitor@x.com', 'hi')
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('throws when Resend returns an error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'send failed' } })
    await expect(sendLeadFollowup(BOT, 'visitor@x.com', 'hi')).rejects.toThrow('send failed')
  })
})
