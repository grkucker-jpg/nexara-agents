import { getSupabaseAdmin } from './supabase'

export const WEBSITE_PRICE = {
  label: 'Custom Website',
  amountCents: 49900,
  priceEnv: 'STRIPE_PRICE_WEBSITE',
} as const

export interface WebsiteOrder {
  id: string
  created_at: string
  amount_cents: number
  status: string
  customer_name: string
  customer_email: string
  business_name: string | null
  brief: string
  wants_agent: boolean
  stripe_session_id: string | null
}

export async function createOrder(input: {
  customerName: string
  customerEmail: string
  businessName?: string
  brief: string
  wantsAgent: boolean
}): Promise<{ id: string }> {
  const { data, error } = await getSupabaseAdmin()
    .from('website_orders')
    .insert({
      amount_cents: WEBSITE_PRICE.amountCents,
      customer_name: input.customerName,
      customer_email: input.customerEmail,
      business_name: input.businessName ?? null,
      brief: input.brief,
      wants_agent: input.wantsAgent,
    })
    .select('id')
    .single()
  if (error) throw new Error((error as { message?: string }).message ?? 'order insert failed')
  return { id: (data as { id: string }).id }
}

export async function attachSession(orderId: string, sessionId: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from('website_orders')
    .update({ stripe_session_id: sessionId })
    .eq('id', orderId)
  if (error) throw new Error((error as { message?: string }).message ?? 'attach session failed')
}

export async function markOrderPaid(sessionId: string): Promise<WebsiteOrder | null> {
  const { data, error } = await getSupabaseAdmin()
    .from('website_orders')
    .update({ status: 'paid' })
    .eq('stripe_session_id', sessionId)
    .eq('status', 'pending')
    .select()
    .maybeSingle()
  if (error) throw new Error((error as { message?: string }).message ?? 'mark paid failed')
  return (data as WebsiteOrder | null) ?? null
}
