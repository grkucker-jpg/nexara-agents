import express from 'express'
import path from 'path'
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'
import { addToWaitlist } from './waitlist'
import { requireAuth, AuthedRequest } from './auth'
import { saveRun, getRuns } from './runs'

const app = express()
app.use(express.json())

// Inline SVG favicon (the Nexara lightning bolt) so browsers stop 404ing on /favicon.ico.
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#7C3AED"/><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" fill="white"/></svg>'
app.get('/favicon.ico', (_req, res) => {
  res.type('image/svg+xml').send(FAVICON)
})

app.use(express.static(path.join(__dirname, '../public')))

// Pages
app.get('/app', (_req, res) => res.sendFile(path.join(__dirname, '../public/app.html')))
app.get('/login', (_req, res) => res.sendFile(path.join(__dirname, '../public/login.html')))
app.get('/history', (_req, res) => res.sendFile(path.join(__dirname, '../public/history.html')))

// Public config for the browser Supabase SDK (anon key is safe to expose).
app.get('/api/config', (_req, res) => {
  res.json({
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  })
})

// Run an agent — requires login, saves the run to history (best-effort).
app.post('/api/run', requireAuth, async (req: AuthedRequest, res) => {
  const { workflow, input } = req.body
  try {
    let result
    if (workflow === 'email-triage')          result = await runEmailTriage(input)
    else if (workflow === 'lead-enrichment')  result = await runLeadEnrichment(input)
    else if (workflow === 'slack-notifier')   result = await runSlackNotifier(input)
    else return res.status(400).json({ error: `Unknown workflow: ${workflow}` })

    try {
      await saveRun(req.userId!, workflow, input, result.output)
    } catch (saveErr) {
      console.error('[history] failed to save run:', saveErr)
    }

    res.json({ output: result.output })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// The logged-in user's run history.
app.get('/api/history', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const runs = await getRuns(req.userId!)
    res.json({ runs })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

app.post('/api/waitlist', async (req, res) => {
  try {
    await addToWaitlist(req.body?.email)
    res.json({ ok: true })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not join waitlist.' })
  }
})

// Railway's generated domain for this service forwards to port 3000, so we bind there.
const PORT = 3000
app.listen(PORT, '0.0.0.0', () => console.log(`Nexara running on port ${PORT}`))
