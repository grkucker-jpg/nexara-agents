import * as cheerio from 'cheerio'
import { lookup } from 'dns/promises'
import { isIP } from 'net'

const MAX_CHARS = 12000
const TIMEOUT_MS = 8000
const MAX_REDIRECTS = 3
const SKIP_EXT = /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mov|mp3|css|js|ico|woff2?|ttf)(\?|$)/i

function isHttpUrl(u: string): boolean {
  try {
    const parsed = new URL(u)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

// SSRF guard: reject private / loopback / link-local / cloud-metadata addresses.
function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, '')
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(v)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(v)) return true
  if (v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true
  return false
}

// Throws if the host is internal, an IP literal in a private range, or resolves to one.
async function assertPublicHost(hostname: string): Promise<void> {
  const h = hostname.toLowerCase()
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) throw new Error('blocked host')
  if (isIP(h)) {
    if (isPrivateIp(h)) throw new Error('blocked address')
    return
  }
  const { address } = await lookup(h) // resolves A/AAAA; catches hostnames pointing at private IPs
  if (isPrivateIp(address)) throw new Error('blocked address')
}

// Fetch with SSRF checks at every hop (manual redirect following, re-validated each time).
async function safeFetch(url: string, hops = 0): Promise<Response | null> {
  if (hops > MAX_REDIRECTS) return null
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  try { await assertPublicHost(u.hostname) } catch { return null }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'manual' })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) return null
      return await safeFetch(new URL(loc, url).toString(), hops + 1)
    }
    return res
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchHtml(url: string): Promise<string | null> {
  const res = await safeFetch(url)
  if (!res || !res.ok) return null
  const ct = res.headers.get('content-type') || ''
  if (!ct.toLowerCase().includes('text/html')) return null
  return await res.text()
}

export function extractText(html: string): string {
  const $ = cheerio.load(html)
  $('script, style, noscript, svg, nav, footer, header').remove()
  const raw = $('body').text() || $.root().text()
  return raw.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function extractLinks(html: string, baseUrl: string): string[] {
  const $ = cheerio.load(html)
  const base = new URL(baseUrl)
  const seen = new Set<string>()
  const out: string[] = []
  $('a[href]').each((_i, el) => {
    const href = $(el).attr('href')
    if (!href) return
    let abs: URL
    try { abs = new URL(href, base) } catch { return }
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return
    if (abs.hostname !== base.hostname) return
    if (SKIP_EXT.test(abs.pathname)) return
    abs.hash = ''
    const key = abs.toString()
    if (key === baseUrl || seen.has(key)) return
    seen.add(key)
    out.push(key)
  })
  return out
}

export async function crawlSite(startUrl: string, maxPages = 6): Promise<string> {
  if (!isHttpUrl(startUrl)) throw new Error('Please enter a valid http(s) URL.')

  const startHtml = await fetchHtml(startUrl)
  if (startHtml === null) throw new Error('Could not load that page.')

  const sections: string[] = [`# ${startUrl}\n${extractText(startHtml)}`]
  const links = extractLinks(startHtml, startUrl).slice(0, maxPages - 1)

  for (const link of links) {
    const html = await fetchHtml(link)
    if (html === null) continue
    sections.push(`# ${link}\n${extractText(html)}`)
  }

  return sections.join('\n\n').slice(0, MAX_CHARS)
}
