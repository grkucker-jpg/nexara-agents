import { getSupabaseAdmin } from './supabase'

export interface Lead {
  id: string
  email: string
  message: string
  created_at: string
}

export async function saveLead(botId: string, email: string, message: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('leads')
    .insert({ bot_id: botId, email, message })
  if (error) throw new Error(error.message)
}

export async function getLeadsByUser(userId: string): Promise<Lead[]> {
  // Join leads -> bots and filter by the bot owner.
  const { data, error } = await getSupabaseAdmin()
    .from('leads')
    .select('id, email, message, created_at, bots!inner(user_id)')
    .eq('bots.user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Lead[]
}
