import { describe, it, expect, vi, beforeEach } from 'vitest'
import { crawlSite } from '../src/crawl'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

// DNS resolves to a public IP in tests (no real network); SSRF guard still
// blocks private IP literals + internal hostnames without resolving.
vi.mock('dns/promises', () => ({ lookup: vi.fn(async () => ({ address: '93.184.216.34' })) }))

function htmlPage(body: string) {
  return {
    ok: true,
    headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
    text: async () => body,
  }
}

beforeEach(() => vi.clearAllMocks())

describe('crawlSite', () => {
  it('throws on an invalid URL', async () => {
    await expect(crawlSite('not-a-url')).rejects.toThrow(/valid/i)
  })

  it('blocks SSRF to private / cloud-metadata addresses without fetching', async () => {
    await expect(crawlSite('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/Could not load/i)
    await expect(crawlSite('http://localhost:3000/admin')).rejects.toThrow(/Could not load/i)
    await expect(crawlSite('http://127.0.0.1/')).rejects.toThrow(/Could not load/i)
    expect(mockFetch).not.toHaveBeenCalled() // guard trips before any request
  })

  it('throws when the start page fetch fails', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, headers: { get: () => 'text/html' }, text: async () => '' })
    await expect(crawlSite('https://acme.com')).rejects.toThrow(/Could not load/i)
  })

  it('extracts visible text and strips script/style/nav', async () => {
    mockFetch.mockResolvedValueOnce(htmlPage(
      '<html><head><style>.x{}</style></head><body><nav>MENU</nav><h1>Welcome</h1><p>We sell coffee.</p><script>var a=1</script></body></html>'
    ))
    const text = await crawlSite('https://acme.com', 1)
    expect(text).toContain('Welcome')
    expect(text).toContain('We sell coffee.')
    expect(text).not.toContain('MENU')
    expect(text).not.toContain('var a=1')
  })

  it('follows a same-domain link and includes its text, skips external links', async () => {
    mockFetch
      .mockResolvedValueOnce(htmlPage('<body><p>Home page</p><a href="/about">About</a><a href="https://other.com/x">Ext</a></body>'))
      .mockResolvedValueOnce(htmlPage('<body><p>About us text</p></body>'))
    const text = await crawlSite('https://acme.com', 6)
    expect(text).toContain('Home page')
    expect(text).toContain('About us text')
    // only 2 fetches: start + /about ; external not fetched
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(mockFetch.mock.calls.some(c => String(c[0]).includes('other.com'))).toBe(false)
  })

  it('caps total fetched pages at maxPages', async () => {
    mockFetch.mockImplementation(async () =>
      htmlPage('<body><p>page</p><a href="/a">a</a><a href="/b">b</a><a href="/c">c</a><a href="/d">d</a><a href="/e">e</a></body>')
    )
    await crawlSite('https://acme.com', 3)
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })

  it('skips a linked page whose fetch fails but keeps start-page text', async () => {
    mockFetch
      .mockResolvedValueOnce(htmlPage('<body><p>Start text</p><a href="/broken">b</a></body>'))
      .mockRejectedValueOnce(new Error('network'))
    const text = await crawlSite('https://acme.com', 6)
    expect(text).toContain('Start text')
  })

  it('truncates combined output to 12000 chars', async () => {
    const big = '<body><p>' + 'x'.repeat(20000) + '</p></body>'
    mockFetch.mockResolvedValueOnce(htmlPage(big))
    const text = await crawlSite('https://acme.com', 1)
    expect(text.length).toBeLessThanOrEqual(12000)
  })
})
