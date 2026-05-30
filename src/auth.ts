import type { Request, Response, NextFunction } from 'express'
import { getSupabaseAdmin } from './supabase'

// Express request augmented with the authenticated user id.
export interface AuthedRequest extends Request {
  userId?: string
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) {
    res.status(401).json({ error: 'Not authenticated' })
    return
  }
  const { data, error } = await getSupabaseAdmin().auth.getUser(token)
  if (error || !data.user) {
    res.status(401).json({ error: 'Invalid or expired session' })
    return
  }
  req.userId = data.user.id
  next()
}
