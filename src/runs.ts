import { getSupabaseAdmin } from './supabase'

export interface RunRecord {
  id: string
  workflow: string
  input: Record<string, unknown>
  output: string
  created_at: string
}

export async function saveRun(
  userId: string,
  workflow: string,
  input: Record<string, unknown>,
  output: string
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('runs')
    .insert({ user_id: userId, workflow, input, output })
  if (error) throw new Error(error.message)
}

export async function getRuns(userId: string): Promise<RunRecord[]> {
  const { data, error } = await getSupabaseAdmin()
    .from('runs')
    .select('id, workflow, input, output, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as RunRecord[]
}
