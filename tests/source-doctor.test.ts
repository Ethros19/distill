import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/granola', () => ({}))
vi.mock('@/lib/secrets', () => ({ SECRET_SETTING_KEYS: [], decryptSecret: vi.fn(), isEncrypted: vi.fn(), isSecretsConfigured: () => false }))

import { openProblem, redact, SAFE_FIXES } from '@/lib/source-doctor/types'
import { feedFinding, findNearbyFeed, probeFeed } from '@/lib/source-doctor/checks'
import { describeFeedError } from '@/lib/feed-errors'
import { FEED_HEADERS } from '@/lib/feed-fetch'
import type { FeedSource } from '@/lib/schema'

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

  it('sends the same headers as the poller', async () => {
    fetchMock.mockResolvedValueOnce(response(RSS, { url: 'https://x.test/feed' }))
    await probeFeed('https://x.test/feed')
    expect(fetchMock.mock.calls[0][1].headers).toBe(FEED_HEADERS)
  })

  it('reports failures, including the cause fetch hides', async () => {
    fetchMock.mockResolvedValueOnce(response('<html>hi</html>', { url: 'https://x.test/', type: 'text/html' }))
    expect(await probeFeed('https://x.test/')).toEqual({ kind: 'failed', error: 'Feed not recognized as RSS 1 or 2.' })
    fetchMock.mockResolvedValueOnce(response('', { status: 403, url: 'https://x.test/feed' }))
    expect(await probeFeed('https://x.test/feed')).toEqual({ kind: 'failed', error: 'HTTP 403' })
    fetchMock.mockRejectedValueOnce(new Error('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND x.test') }))
    expect(await probeFeed('https://x.test/feed')).toEqual({
      kind: 'failed',
      error: 'fetch failed (getaddrinfo ENOTFOUND x.test)',
    })
  })
})

describe('findNearbyFeed', () => {
  /** Serve feeds at `feeds`; everything else is a 404, apart from the home page */
  function site(feeds: string[], { home = '', redirect = {} as Record<string, string> } = {}) {
    const mock = vi.fn(async (url: string) => {
      const final = redirect[url] ?? url
      if (feeds.includes(final)) return response(RSS, { url: final })
      if (url === 'https://x.test') return response(home, { url: 'https://x.test/', type: 'text/html' })
      return response('', { status: 404, url })
    })
    vi.stubGlobal('fetch', mock)
    return mock
  }
  afterEach(() => vi.unstubAllGlobals())

  it('prefers a feed the home page links to, but not its comments feed', async () => {
    const link = (href: string) => `<link rel="alternate" type="application/rss+xml" href="${href}">`
    site(['https://x.test/comments/feed', 'https://x.test/news.rss', 'https://x.test/feed'], {
      home: link('/comments/feed') + link('/news.rss'),
    })
    expect(await findNearbyFeed('https://x.test/old')).toBe('https://x.test/news.rss')
  })

  it('tries the same section before the whole site', async () => {
    site(['https://x.test/blog/rss.xml', 'https://x.test/feed'])
    expect(await findNearbyFeed('https://x.test/blog/old-feed')).toBe('https://x.test/blog/rss.xml')
  })

  it('skips addresses already in use and guesses that lead to another site', async () => {
    site(['https://x.test/feed', 'https://parked.test/feed'], {
      redirect: { 'https://x.test/rss.xml': 'https://parked.test/feed' },
    })
    expect(await findNearbyFeed('https://x.test/old', ['https://x.test/feed/'])).toBeNull()
  })
})

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

describe('describeFeedError', () => {
  const kind = (raw: string, days = 1) => describeFeedError(raw, { lastPolledAt: daysAgo(days), createdAt: daysAgo(200) })

  it.each([
    ['Status code 403', 'blocked', false],
    ['Status code 404', 'gone', true],
    ['Status code 429', 'busy', false],
    ['Status code 503', 'site_down', false],
    ['Request timed out after 8000ms', 'site_down', false],
    ['Feed fetch timed out', 'site_down', false],
    ['fetch failed (getaddrinfo ENOTFOUND x.test)', 'no_site', true],
    ['Feed not recognized as RSS 1 or 2.', 'not_feed', true],
    ['something odd', 'unknown', false],
  ])('%s -> %s', (raw, expected, dead) => {
    const info = kind(raw)
    expect(info).toMatchObject({ kind: expected, dead })
    expect(info.summary + info.advice).not.toMatch(/status code|HTTP|\b[45]\d\d\b/i)
  })

  it('stops calling a 429 temporary once it has lasted a week', () => {
    expect(kind('Status code 429', 10).kind).toBe('blocked')
    expect(kind('Status code 429', 100).dead).toBe(true)
  })

  it('says when a feed never worked', () => {
    expect(describeFeedError('Status code 404', { lastPolledAt: null, createdAt: daysAgo(3) }).advice).toContain('never worked')
  })
})

describe('feedFinding', () => {
  const feed = (days: number) =>
    ({ id: 'f1', name: 'Acme', url: 'https://x.test/feed', lastPolledAt: daysAgo(days), createdAt: daysAgo(200) }) as FeedSource

  it('offers turn off and a confirmed remove for a dead feed', () => {
    const f = feedFinding(feed(100), { kind: 'failed', error: 'HTTP 429' })
    expect(f.severity).toBe('error')
    expect(f.fix?.action).toBe('disable_feed')
    expect(f.moreFixes?.map((x) => x.action)).toEqual(['remove_feed'])
    expect(f.moreFixes?.[0].confirm).toContain('Acme')
  })

  it('needs a click to switch to another feed on the site, and can still remove', () => {
    const f = feedFinding(feed(100), { kind: 'nearby', url: 'https://x.test/rss.xml' })
    expect(f.fix).toMatchObject({ action: 'update_feed_url', params: { url: 'https://x.test/rss.xml' } })
    expect([...SAFE_FIXES]).not.toContain('update_feed_url')
    expect(f.moreFixes?.map((x) => x.action)).toEqual(['remove_feed'])
    expect(f.detail).toContain('may cover different content')
  })

  it('only offers a retry for a passing outage', () => {
    const f = feedFinding(feed(1), { kind: 'failed', error: 'HTTP 503' })
    expect(f).toMatchObject({ severity: 'warning', fix: { action: 'repoll_feed' } })
    expect(f.moreFixes).toBeUndefined()
  })
})

describe('a source that is off', () => {
  const off = { id: 'f1', name: 'Acme', url: 'https://x.test/feed', enabled: false, lastError: null, lastPolledAt: daysAgo(1), createdAt: daysAgo(200) } as FeedSource

  it('is a suggestion, not a problem, when it works', () => {
    const f = feedFinding(off, { kind: 'ok' })
    expect(f).toMatchObject({ severity: 'info', fix: { action: 'enable_feed' } })
    expect(f.moreFixes?.map((x) => x.action)).toEqual(['keep_feed_off'])
    expect(openProblem({ ranAt: '', trigger: 'manual', findings: [f] }, 'feeds')).toBeNull()
    expect([...SAFE_FIXES]).not.toContain('enable_feed')
  })
})
