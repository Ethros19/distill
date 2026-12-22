import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/granola', () => ({}))
vi.mock('@/lib/secrets', () => ({ SECRET_SETTING_KEYS: [], decryptSecret: vi.fn(), isEncrypted: vi.fn(), isSecretsConfigured: () => false }))

import { redact, SAFE_FIXES } from '@/lib/source-doctor/types'
import { probeFeed } from '@/lib/source-doctor/checks'

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><item><title>a</title><link>https://x.test/a</link></item></channel></rss>`

function response(body: string, { status = 200, url = '', type = 'application/rss+xml' } = {}) {
  const res = new Response(body, { status, headers: { 'content-type': type } })
  Object.defineProperty(res, 'url', { value: url })
  return res
}

describe('redact', () => {
  it('hides credentials but keeps Granola folder and note IDs', () => {
    const out = redact(
      'key grn_abcdefghijkl and sk-ant-api03-zzzzzzzz and re_12345678abc, Bearer abc.def, fol_aaaaaaaaaaaaaa, postgres://u:p@h/db',
    )
    expect(out).not.toMatch(/grn_abc|sk-ant-api03|re_1234|abc\.def|u:p@h/)
    expect(out).toContain('fol_aaaaaaaaaaaaaa')
  })
})

describe('SAFE_FIXES', () => {
  it('only lets the daily run retry work, never change configuration', () => {
    expect([...SAFE_FIXES].sort()).toEqual(['granola_sync', 'repoll_feed', 'retry_unprocessed'])
  })
})

describe('probeFeed', () => {
  const fetchMock = vi.fn()
  beforeEach(() => vi.stubGlobal('fetch', fetchMock))
  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('reports a working feed', async () => {
    fetchMock.mockResolvedValueOnce(response(RSS, { url: 'https://x.test/feed' }))
    expect(await probeFeed('https://x.test/feed')).toEqual({ kind: 'ok' })
  })

  it('reports a feed that redirected to a new address', async () => {
    fetchMock.mockResolvedValueOnce(response(RSS, { url: 'https://new.test/feed.xml' }))
    expect(await probeFeed('https://x.test/feed')).toEqual({ kind: 'moved', url: 'https://new.test/feed.xml' })
  })

  it('finds the feed linked from an HTML page', async () => {
    const html = `<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml"></head></html>`
    fetchMock
      .mockResolvedValueOnce(response(html, { url: 'https://x.test/blog', type: 'text/html' }))
      .mockResolvedValueOnce(response(RSS, { url: 'https://x.test/rss.xml' }))
    expect(await probeFeed('https://x.test/blog')).toEqual({ kind: 'discovered', url: 'https://x.test/rss.xml' })
  })

  it('reports a page with no feed', async () => {
    fetchMock.mockResolvedValueOnce(response('<html><body>hi</body></html>', { url: 'https://x.test/', type: 'text/html' }))
    expect(await probeFeed('https://x.test/')).toEqual({ kind: 'not_feed' })
  })

  it('treats 404 and 410 as gone', async () => {
    fetchMock.mockResolvedValueOnce(response('', { status: 404, url: 'https://x.test/feed' }))
    expect(await probeFeed('https://x.test/feed')).toEqual({ kind: 'gone', status: 404 })
  })

  it('treats 5xx and timeouts as transient', async () => {
    fetchMock.mockResolvedValueOnce(response('', { status: 503, url: 'https://x.test/feed' }))
    expect((await probeFeed('https://x.test/feed')).kind).toBe('transient')
    fetchMock.mockRejectedValueOnce(new Error('The operation was aborted due to timeout'))
    expect((await probeFeed('https://x.test/feed')).kind).toBe('transient')
  })

  it('leaves other failures unknown, for the LLM to explain', async () => {
    fetchMock.mockResolvedValueOnce(response('', { status: 403, url: 'https://x.test/feed' }))
    expect(await probeFeed('https://x.test/feed')).toEqual({ kind: 'unknown', error: 'HTTP 403 from x.test' })
  })
})
