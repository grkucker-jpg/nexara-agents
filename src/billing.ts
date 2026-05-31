import { getSupabaseAdmin } from './supabase'

export interface Subscription {
  plan: 'free' | 'pro' | 'business'
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  status: string | null
}

const FREE_DEFAULT: Subscription = {
  plan: 'free',
  stripe_customer_id: null,
  stripe_subscription_id: null,
  status: null,
}

export async function getSubscription(userId: string): Promise<Subscription> {
  const { data, error } = await getSupabaseAdmin()
    .from('subscriptions')
    .select('plan, stripe_customer_id, stripe_subscription_id, status')
    .eq('user_id', userId)
    .single()
  if (error) {
    if ((error as { code?: string }).code === 'PGRST116') return { ...FREE_DEFAULT }
    throw new Error(error.message)
  }
  return data as Subscription
}

export async function setPlan(
  userId: string,
  fields: Partial<Subscription>
): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('subscriptions')
    .upsert({ user_id: userId, updated_at: new Date().toISOString(), ...fields }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}
