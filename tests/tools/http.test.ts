import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHttpTools } from '../../src/tools/http'
import { createContext } from '../../src/engine/context'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

beforeEach(() => vi.clearAllMocks())

describe('http_get tool', () => {
  it('fetches a URL and returns parsed JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => JSON.stringify({ name: 'Acme Corp' }),
    })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    const result = await get.execute({ url: 'https://example.com/api' }, createContext())
    expect(result).toEqual({ name: 'Acme Corp' })
  })

  it('returns text when response is not JSON', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      text: async () => 'plain text response',
    })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    const result = await get.execute({ url: 'https://example.com' }, createContext())
    expect(result).toBe('plain text response')
  })

  it('throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, text: async () => 'Not Found' })

    const tools = createHttpTools()
    const get = tools.find(t => t.name === 'http_get')!
    await expect(
      get.execute({ url: 'https://example.com/404' }, createContext())
    ).rejects.toThrow('HTTP error')
  })
})
