import { getSupabaseAdmin } from './supabase'

export interface Bot {
  id: string
  name: string
  knowledge: string
  user_id: string
}

export async function getBotByUser(userId: string): Promise<Bot | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .select('id, name, knowledge, user_id')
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
    .select('id, name, knowledge, user_id')
    .eq('id', botId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return null
    throw new Error(error.message)
  }
  return data as Bot
}

export async function upsertBot(userId: string, name: string, knowledge: string): Promise<Bot> {
  const { data, error } = await getSupabaseAdmin()
    .from('bots')
    .upsert({ user_id: userId, name, knowledge }, { onConflict: 'user_id' })
    .select('id, name, knowledge, user_id')
    .single()
  if (error) throw new Error(error.message)
  return data as Bot
}
