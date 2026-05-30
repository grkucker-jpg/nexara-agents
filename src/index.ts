import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'

const [, , workflow, jsonInput] = process.argv

if (!workflow || !jsonInput) {
  console.error('Usage: tsx src/index.ts <workflow> <json-input>')
  console.error('Workflows: lead-enrichment, email-triage, slack-notifier')
  console.error('Example: tsx src/index.ts email-triage \'{"subject":"Help","body":"App broken","from":"u@co.com"}\'')
  process.exit(1)
}

let input: Record<string, unknown>
try {
  input = JSON.parse(jsonInput)
} catch {
  console.error('Invalid JSON input')
  process.exit(1)
}

const runners: Record<string, (input: any) => Promise<{ output: string }>> = {
  'lead-enrichment': runLeadEnrichment,
  'email-triage': runEmailTriage,
  'slack-notifier': runSlackNotifier,
}

const runner = runners[workflow]
if (!runner) {
  console.error(`Unknown workflow: "${workflow}". Available: ${Object.keys(runners).join(', ')}`)
  process.exit(1)
}

console.log(`Running workflow: ${workflow}\n`)
runner(input)
  .then(result => {
    console.log('\n--- Result ---')
    console.log(result.output)
  })
  .catch(err => {
    console.error('Workflow failed:', err.message)
    process.exit(1)
  })
