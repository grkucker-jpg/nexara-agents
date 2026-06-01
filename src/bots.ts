import { getSupabaseAdmin } from './supabase'

export interface Bot {
  id: string
  name: string
  knowledge: string
  user_id: string
  accent_color: string
  header_text: string
  auto_followup: boolean
  greeting: string
  phone: string
  contact_email: string
  suggested_questions: string
  theme: string
}

export interface BotStyle {
  name: string
  accent_color: string
  header_text: string
  greeting: string
}

const SELECT_FULL = 'id, name, knowledge, user_id, accent_color, header_text, auto_followup, greeting, phone, contact_email, suggested_questions, theme'

export async function getBotByUser(userId: string): Promise<Bot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select(SELECT_FULL)
    .eq('user_id', userId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null // no row
    throw new Error(error.message)
  }
  return data as Bot
}

export async function getBotById(botId: string): Promise<Bot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select(SELECT_FULL)
    .eq('id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as Bot
}

// Public-safe styling only — never returns knowledge or user_id.
export async function getBotStyle(botId: string): Promise<BotStyle | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select('name, accent_color, header_text, greeting')
    .eq('id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as BotStyle
}

export async function upsertBot(
  userId: string,
  name: string,
  knowledge: string,
  accentColor: string,
  headerText: string,
  autoFollowup: boolean,
  greeting: string,
  phone: string,
  contactEmail: string,
  suggestedQuestions: string,
  theme: string
): Promise<Bot> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .upsert(
      { user_id: userId, name, knowledge, accent_color: accentColor, header_text: headerText, auto_followup: autoFollowup, greeting, phone, contact_email: contactEmail, suggested_questions: suggestedQuestions, theme },
      { onConflict: 'user_id' }
    )
    .select(SELECT_FULL)
    .single()
  if (error) throw new Error(error.message)
  return data as Bot
}
