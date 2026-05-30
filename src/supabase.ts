import { createClient, SupabaseClient } from '@supabase/supabase-js'
import 'dotenv/config'

let cached: SupabaseClient | null = null

// Backend Supabase client using the service-role key. Bypasses Row-Level Security,
// so all callers MUST scope queries by the authenticated user id themselves.
export function getSupabaseAdmin(): SupabaseClient {
  if (cached) return cached
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set')
  }
  cached = createClient(url, key, { auth: { persistSession: false } })
  return cached
}
