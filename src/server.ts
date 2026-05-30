import express from 'express'
import path from 'path'
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '../public')))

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

const PORT = 3000
app.listen(PORT, () => console.log(`Nexara running at http://localhost:${PORT}`))
