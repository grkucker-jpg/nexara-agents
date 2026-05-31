import StripeConstructor from 'stripe'
import 'dotenv/config'

type StripeClient = InstanceType<typeof StripeConstructor>

let cached: StripeClient | null = null
function client(): StripeClient {
  if (cached) return cached
  cached = new StripeConstructor(process.env.STRIPE_SECRET_KEY ?? '')
  return cached
}

function baseUrl(): string {
  return process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
}

export async function createCheckoutSession(
  userId: string,
  plan: 'pro' | 'business',
  customerId?: string
): Promise<string> {
  const priceId = plan === 'business'
    ? (process.env.STRIPE_PRICE_ID_BUSINESS ?? '')
    : (process.env.STRIPE_PRICE_ID ?? '')
  const session = await client().checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: userId,
    metadata: { user_id: userId, plan },
    ...(customerId ? { customer: customerId } : {}),
    success_url: `${baseUrl()}/dashboard?upgraded=1`,
    cancel_url: `${baseUrl()}/dashboard`,
  })
  return session.url ?? ''
}

export async function createWebsiteCheckoutSession(
  orderId: string,
  customerEmail: string
): Promise<{ url: string; sessionId: string }> {
  const session = await client().checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: process.env.STRIPE_PRICE_WEBSITE ?? '', quantity: 1 }],
    customer_email: customerEmail,
    metadata: { type: 'website_order', order_id: orderId },
    success_url: `${baseUrl()}/websites?ordered=1`,
    cancel_url: `${baseUrl()}/websites`,
  })
  return { url: session.url ?? '', sessionId: session.id }
}

export async function createPortalSession(customerId: string): Promise<string> {
  const session = await client().billingPortal.sessions.create({
    customer: customerId,
    return_url: `${baseUrl()}/dashboard`,
  })
  return session.url
}

export function verifyWebhook(rawBody: Buffer, signature: string) {
  return client().webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET ?? '')
}
