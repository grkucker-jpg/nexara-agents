import express from 'express'
import path from 'path'
import 'dotenv/config'
import { runLeadEnrichment } from './workflows/lead-enrichment'
import { runEmailTriage } from './workflows/email-triage'
import { runSlackNotifier } from './workflows/slack-notifier'
import { addToWaitlist } from './waitlist'
import { requireAuth, AuthedRequest } from './auth'
import { saveRun, getRuns } from './runs'
import { getBotByUser, upsertBot, getBotById } from './bots'
import { saveLead, getLeadsByUser } from './leads'
import { answer, ChatMessage } from './support-chat'
import { createCheckoutSession, createPortalSession, verifyWebhook, createWebsiteCheckoutSession } from './stripe'
import { getSubscription, setPlan } from './billing'
import { checkLimit, incrementUsage } from './usage'
import { notifyOwnerOfLead } from './lead-notify'
import { sendLeadFollowup } from './lead-followup'
import { checkRate } from './rate-limit'
import { crawlSite } from './crawl'
import { getAvailability, upsertAvailability, getAvailableSlots, createBooking, createBookings, getBookings, getBookingsForFeed, Availability } from './scheduling'
import { notifyBooking, notifyBookings } from './booking-notify'
import { calendarToken, verifyCalendarToken } from './calendar-feed'
import { createOrder, attachSession, markOrderPaid } from './website-orders'
import { notifyWebsiteOrder } from './website-notify'
import { buildIcsCalendar } from './ics'

const app = express()

// Stripe webhook needs the raw body for signature verification, so it is
// registered before the global JSON parser.
app.post('/api/stripe-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature']
  let event
  try {
    event = verifyWebhook(req.body as Buffer, typeof sig === 'string' ? sig : '')
  } catch (err) {
    return res.status(400).send(`Webhook signature error: ${err instanceof Error ? err.message : 'invalid'}`)
  }
  try {
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object as { id?: string; client_reference_id?: string; customer?: string; subscription?: string; metadata?: { plan?: string; type?: string; order_id?: string } }
      if (s.metadata?.type === 'website_order') {
        const order = await markOrderPaid(s.id ?? '')
        if (order) notifyWebsiteOrder(order).catch(e => console.error('[website-notify] failed:', e))
      } else if (s.client_reference_id) {
        const paidPlan = s.metadata?.plan === 'business' ? 'business' : 'pro'
        await setPlan(s.client_reference_id, {
          plan: paidPlan,
          stripe_customer_id: s.customer ?? null,
          stripe_subscription_id: s.subscription ?? null,
          status: 'active',
        })
      }
    } else if (event.type === 'customer.subscription.deleted') {
      const sub = event.data.object as { metadata?: { user_id?: string } }
      if (sub.metadata?.user_id) await setPlan(sub.metadata.user_id, { plan: 'free', status: 'canceled' })
    } else if (event.type === 'customer.subscription.updated') {
      const sub = event.data.object as { metadata?: { user_id?: string }; status?: string }
      if (sub.metadata?.user_id) await setPlan(sub.metadata.user_id, { status: sub.status ?? null })
    }
  } catch (err) {
    console.error('[stripe-webhook] processing error:', err)
  }
  res.json({ received: true })
})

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
app.get('/dashboard', (_req, res) => res.sendFile(path.join(__dirname, '../public/dashboard.html')))
app.get('/demo', (_req, res) => res.sendFile(path.join(__dirname, '../public/demo.html')))
app.get('/websites', (_req, res) => res.sendFile(path.join(__dirname, '../public/websites.html')))
app.get('/video', (_req, res) => res.sendFile(path.join(__dirname, '../public/video.html')))
app.get('/demos/ridgeline', (_req, res) => res.sendFile(path.join(__dirname, '../public/demos/ridgeline-cellars.html')))
app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, '../public/privacy.html')))
app.get('/terms', (_req, res) => res.sendFile(path.join(__dirname, '../public/terms.html')))
app.get('/widget.js', (_req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.type('application/javascript')
  res.sendFile(path.join(__dirname, '../public/widget.js'))
})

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

// Owner: read their bot config
app.get('/api/bot', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    res.json({ bot })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: save (create/update) their bot config
app.put('/api/bot', requireAuth, async (req: AuthedRequest, res) => {
  const { name, knowledge, accentColor, headerText, autoFollowup, greeting, phone, contactEmail, suggestedQuestions, theme } = req.body ?? {}
  if (typeof name !== 'string' || typeof knowledge !== 'string') {
    return res.status(400).json({ error: 'name and knowledge are required' })
  }
  const color = typeof accentColor === 'string' && accentColor.trim() ? accentColor.trim() : '#7C3AED'
  const header = typeof headerText === 'string' && headerText.trim() ? headerText.trim() : 'Chat with us'
  const followup = typeof autoFollowup === 'boolean' ? autoFollowup : true
  const greet = typeof greeting === 'string' && greeting.trim() ? greeting.trim() : 'Hi! How can I help you today?'
  const ph = typeof phone === 'string' ? phone.trim() : ''
  const cEmail = typeof contactEmail === 'string' ? contactEmail.trim() : ''
  const sq = typeof suggestedQuestions === 'string' ? suggestedQuestions.trim() : ''
  const th = theme === 'light' || theme === 'dark' ? theme : 'auto'
  try {
    const bot = await upsertBot(req.userId!, name.trim() || 'Support Bot', knowledge, color, header, followup, greet, ph, cEmail, sq, th)
    res.json({ bot })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: list captured leads
app.get('/api/leads', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const leads = await getLeadsByUser(req.userId!)
    res.json({ leads })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: import knowledge by crawling their website (fills the dashboard box; does not save)
app.post('/api/crawl', requireAuth, async (req: AuthedRequest, res) => {
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : ''
  if (!url) return res.status(400).json({ error: 'url is required' })
  try {
    const text = await crawlSite(url)
    res.json({ text })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not import that site' })
  }
})

// Owner: read their bot's availability (null if no bot)
app.get('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.json({ availability: null })
    const a = await getAvailability(bot.id)
    res.json({ availability: a })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: save availability
app.put('/api/availability', requireAuth, async (req: AuthedRequest, res) => {
  const b = req.body ?? {}
  const a: Availability = {
    enabled: Boolean(b.enabled),
    timezone: typeof b.timezone === 'string' && b.timezone.trim() ? b.timezone.trim() : 'America/New_York',
    days: Array.isArray(b.days) ? b.days.filter((n: unknown) => typeof n === 'number' && n >= 1 && n <= 7) : [1, 2, 3, 4, 5],
    open_time: typeof b.open_time === 'string' ? b.open_time : '09:00',
    close_time: typeof b.close_time === 'string' ? b.close_time : '17:00',
    slot_minutes: typeof b.slot_minutes === 'number' ? b.slot_minutes : 30,
    window_days: typeof b.window_days === 'number' ? b.window_days : 30,
    send_invites: typeof b.send_invites === 'boolean' ? b.send_invites : true,
    multi_day: typeof b.multiDay === 'boolean' ? b.multiDay : false,
  }
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.status(400).json({ error: 'Create your bot first' })
    const saved = await upsertAvailability(bot.id, a)
    res.json({ availability: saved })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: upcoming bookings
app.get('/api/bookings', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.json({ bookings: [] })
    const bookings = await getBookings(bot.id)
    res.json({ bookings })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: their private calendar subscription URL
app.get('/api/calendar-url', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await getBotByUser(req.userId!)
    if (!bot) return res.json({ url: null })
    const base = process.env.PUBLIC_URL ?? 'https://nexara-agents-production.up.railway.app'
    res.json({ url: `${base}/calendar/${bot.id}/${calendarToken(bot.id)}.ics` })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: iCalendar feed of a bot's bookings (token-gated, no login — calendar apps subscribe to it)
app.get('/calendar/:botId/:token', async (req, res) => {
  const botId = req.params.botId
  const token = (req.params.token || '').replace(/\.ics$/i, '')
  if (!verifyCalendarToken(botId, token)) return res.status(404).send('Not found')
  try {
    const avail = await getAvailability(botId).catch(() => null)
    const duration = avail?.slot_minutes ?? 30
    const bookings = await getBookingsForFeed(botId)
    const ics = buildIcsCalendar(
      bookings.map(b => ({
        uid: b.id + '@nexara',
        startISO: b.slot_start,
        durationMinutes: duration,
        summary: `Booking: ${b.visitor_name}`,
        description: `${b.visitor_email}${b.note ? ' — ' + b.note : ''}`,
      }))
    )
    res.set('Content-Type', 'text/calendar; charset=utf-8')
    res.send(ics)
  } catch (err) {
    res.status(500).send('Calendar feed error')
  }
})

// Owner: current plan + usage
app.get('/api/account', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const { plan, used, limit } = await checkLimit(req.userId!)
    res.json({ plan, used, limit })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Owner: start a Pro checkout
app.post('/api/checkout', requireAuth, async (req: AuthedRequest, res) => {
  const plan = req.body?.plan === 'business' ? 'business' : 'pro'
  try {
    const sub = await getSubscription(req.userId!)
    const url = await createCheckoutSession(req.userId!, plan, sub.stripe_customer_id ?? undefined)
    res.json({ url })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not start checkout' })
  }
})

// Owner: open the Stripe billing portal
app.post('/api/billing-portal', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const sub = await getSubscription(req.userId!)
    if (!sub.stripe_customer_id) return res.status(400).json({ error: 'No billing account yet' })
    const url = await createPortalSession(sub.stripe_customer_id)
    res.json({ url })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not open billing portal' })
  }
})

// Public CORS helper for widget-facing endpoints
function allowCors(res: import('express').Response) {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Headers', 'Content-Type')
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
}
// Per-IP fixed-window throttle for public endpoints. Returns true (and sends 429)
// when the caller is over the limit, so handlers can `if (tooMany(...)) return`.
function tooMany(req: import('express').Request, res: import('express').Response, bucket: string, limit: number, windowMs = 60_000): boolean {
  const fwd = req.headers['x-forwarded-for']
  const ip = (Array.isArray(fwd) ? fwd[0] : (fwd ?? req.socket.remoteAddress ?? 'unknown')).toString().split(',')[0].trim()
  if (!checkRate(bucket + ':' + ip, limit, windowMs)) {
    res.status(429).json({ error: 'Too many requests — please slow down and try again in a minute.' })
    return true
  }
  return false
}
app.options('/api/chat', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/lead', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/slots', (_req, res) => { allowCors(res); res.sendStatus(204) })
app.options('/api/book', (_req, res) => { allowCors(res); res.sendStatus(204) })

// Public: available appointment slots for a bot
app.get('/api/slots', async (req, res) => {
  allowCors(res)
  const botId = typeof req.query.botId === 'string' ? req.query.botId : ''
  if (!botId) return res.status(400).json({ error: 'botId is required' })
  const date = typeof req.query.date === 'string' ? req.query.date : undefined
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const result = await getAvailableSlots(botId, date)
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: book an appointment (single `start`, or several via `starts[]`)
const slotLabel = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
app.post('/api/book', async (req, res) => {
  allowCors(res)
  if (tooMany(req, res, 'book', 10)) return
  const { botId, start, starts, name, email, note } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (!botId || typeof name !== 'string' || !name.trim() || !emailOk) {
    return res.status(400).json({ error: 'botId, name, and a valid email are required' })
  }
  const noteStr = typeof note === 'string' ? note : ''
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })

    // multi-date path: best-effort, report any conflicts
    if (Array.isArray(starts) && starts.length) {
      const cleanStarts = starts.filter((s: unknown) => typeof s === 'string') as string[]
      if (!cleanStarts.length) return res.status(400).json({ error: 'No valid dates provided' })
      const { booked, failed } = await createBookings(botId, cleanStarts, name.trim(), email, noteStr)
      if (booked.length === 1) {
        notifyBooking(botId, booked[0].id, booked[0].start, slotLabel(booked[0].start), email, name.trim(), noteStr)
          .catch(e => console.error('[booking-notify] failed:', e))
      } else if (booked.length > 1) {
        notifyBookings(botId, booked.map(b => ({ id: b.id, start: b.start, label: slotLabel(b.start) })), email, name.trim(), noteStr)
          .catch(e => console.error('[booking-notify] failed:', e))
      }
      return res.json({
        ok: true,
        booked: booked.map(b => ({ start: b.start, label: slotLabel(b.start) })),
        failed: failed.map(f => ({ start: f.start, label: slotLabel(f.start), error: f.error })),
      })
    }

    // single-date path (unchanged behavior)
    if (typeof start !== 'string') return res.status(400).json({ error: 'A date and time are required' })
    const result = await createBooking(botId, start, name.trim(), email, noteStr)
    if ('error' in result) return res.status(409).json({ error: result.error })
    notifyBooking(botId, result.id, start, slotLabel(start), email, name.trim(), noteStr)
      .catch(e => console.error('[booking-notify] failed:', e))
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: order a custom website (brief-first, then Stripe one-time checkout)
app.post('/api/website-order', async (req, res) => {
  if (tooMany(req, res, 'website-order', 6)) return
  const { name, email, business, brief, wantsAgent } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (typeof name !== 'string' || !name.trim() || !emailOk || typeof brief !== 'string' || !brief.trim()) {
    return res.status(400).json({ error: 'Name, a valid email, and a project brief are required' })
  }
  try {
    const { id } = await createOrder({
      customerName: name.trim(),
      customerEmail: email,
      businessName: typeof business === 'string' && business.trim() ? business.trim() : undefined,
      brief: brief.trim(),
      wantsAgent: wantsAgent === true,
    })
    const { url, sessionId } = await createWebsiteCheckoutSession(id, email)
    await attachSession(id, sessionId)
    res.json({ url })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not start checkout' })
  }
})

// Public: a widget fetches its owner's styling (no knowledge/user_id exposed)
app.get('/api/bot-style', async (req, res) => {
  allowCors(res)
  const botId = typeof req.query.botId === 'string' ? req.query.botId : ''
  if (!botId) return res.status(400).json({ error: 'botId is required' })
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    // Business plan hides the "Powered by Nexara" badge. Default to showing it on any lookup error.
    let showBranding = true
    try {
      const sub = await getSubscription(bot.user_id)
      showBranding = sub.plan !== 'business'
    } catch { /* keep branding on error */ }
    let bookingEnabled = false
    let bookingTimezone = ''
    let bookingWindowDays = 30
    let multiDay = false
    try {
      const a = await getAvailability(botId)
      if (a?.enabled) { bookingEnabled = true; bookingTimezone = a.timezone; bookingWindowDays = a.window_days; multiDay = a.multi_day === true }
    } catch { /* default false */ }
    const suggested = (bot.suggested_questions || '').split('\n').map(q => q.trim()).filter(Boolean).slice(0, 4)
    res.json({ name: bot.name, accentColor: bot.accent_color, headerText: bot.header_text, greeting: bot.greeting, showBranding, bookingEnabled, bookingTimezone, bookingWindowDays, multiDay, phone: bot.phone, contactEmail: bot.contact_email, suggestedQuestions: suggested, theme: bot.theme })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: a site visitor asks the bot a question
app.post('/api/chat', async (req, res) => {
  allowCors(res)
  if (tooMany(req, res, 'chat', 20)) return // 20 messages/min/IP — protects Groq quota
  const { botId, messages } = req.body ?? {}
  if (!botId || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'botId and messages are required' })
  }
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const limit = await checkLimit(bot.user_id)
    if (!limit.allowed) {
      return res.json({
        reply: 'Thanks for reaching out! Please leave your email below and our team will follow up with you shortly.',
        limitReached: true,
      })
    }
    const reply = await answer(bot.name, bot.knowledge, messages as ChatMessage[])
    await incrementUsage(bot.user_id)
    res.json({ reply })
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' })
  }
})

// Public: capture a visitor's email
app.post('/api/lead', async (req, res) => {
  allowCors(res)
  if (tooMany(req, res, 'lead', 8)) return
  const { botId, email, message } = req.body ?? {}
  const emailOk = typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (!botId || !emailOk) {
    return res.status(400).json({ error: 'botId and a valid email are required' })
  }
  try {
    const bot = await getBotById(botId)
    if (!bot) return res.status(404).json({ error: 'Bot not found' })
    const leadMessage = typeof message === 'string' ? message : ''
    await saveLead(botId, email, leadMessage)
    // Best-effort: notify the owner. Never blocks or fails the lead capture.
    notifyOwnerOfLead(bot.user_id, email, leadMessage).catch(err =>
      console.error('[lead-notify] failed:', err)
    )
    // Best-effort: AI-draft + send a follow-up to the visitor (gated on bot.auto_followup).
    sendLeadFollowup(bot, email, leadMessage).catch(err =>
      console.error('[lead-followup] failed:', err)
    )
    res.json({ ok: true })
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
