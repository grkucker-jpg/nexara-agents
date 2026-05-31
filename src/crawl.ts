import * as cheerio from 'cheerio'

const MAX_CHARS = 12000
const TIMEOUT_MS = 8000
const SKIP_EXT = /\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mov|mp3|css|js|ico|woff2?|ttf)(\?|$)/i

function isHttpUrl(u: string): boolean {
  try {
    const parsed = new URL(u)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

async function fetchHtml(url: string): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) return null
    const ct = res.headers.get('content-type') || ''
    if (!ct.toLowerCase().includes('text/html')) return null
    return await res.text()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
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
