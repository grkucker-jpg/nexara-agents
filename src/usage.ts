import { getSupabaseAdmin } from './supabase'
import { getSubscription } from './billing'

export const FREE_LIMIT = 100
export const PRO_LIMIT = 2000
export const BUSINESS_LIMIT = 10000

export type Plan = 'free' | 'pro' | 'business'

function limitForPlan(plan: Plan): number {
  if (plan === 'business') return BUSINESS_LIMIT
  if (plan === 'pro') return PRO_LIMIT
  return FREE_LIMIT
}

function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7) // 'YYYY-MM'
}

export async function getUsage(userId: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from('usage')
    .select('count')
    .eq('user_id', userId)
    .eq('period', currentPeriod())
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return 0
    throw new Error(error.message)
  }
  return (data as { count: number }).count
}

export async function incrementUsage(userId: string): Promise<void> {
  const current = await getUsage(userId)
  const { error } = await getSupabaseAdmin()
    .from('usage')
    .upsert(
      { user_id: userId, period: currentPeriod(), count: current + 1 },
      { onConflict: 'user_id,period' }
    )
  if (error) throw new Error(error.message)
}

export interface LimitCheck {
  plan: Plan
  used: number
  limit: number
  allowed: boolean
}

export async function checkLimit(userId: string): Promise<LimitCheck> {
  const sub = await getSubscription(userId)
  const used = await getUsage(userId)
  const limit = limitForPlan(sub.plan)
  return { plan: sub.plan, used, limit, allowed: used < limit }
}
