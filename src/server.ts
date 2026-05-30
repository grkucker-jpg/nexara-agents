import express from 'express'
import path from 'path'
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'
import { addToWaitlist } from './waitlist'

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '../public')))

// Landing page is served at / automatically (public/index.html).
// The interactive demo lives at /app.
app.get('/app', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/app.html'))
})

app.post('/api/run', async (req, res) => {
  const { workflow, input } = req.body
  try {
    let result
    if (workflow === 'email-triage')     result = await runEmailTriage(input)
    else if (workflow === 'lead-enrichment') result = await runLeadEnrichment(input)
    else if (workflow === 'slack-notifier')  result = await runSlackNotifier(input)
    else return res.status(400).json({ error: `Unknown workflow: ${workflow}` })
    res.json({ output: result.output })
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
