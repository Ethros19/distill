import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Finding } from '@/lib/source-doctor/types'

const ID = '11111111-1111-4111-8111-111111111111'
const DAY = 24 * 60 * 60 * 1000
const feed = { id: ID, name: 'Acme News', url: 'https://old.example.com/feed.xml' }
const known = [1, 2, 3].map((n) => ({ rawContent: `Acme announces its product number ${n}\n\nText`, link: `https://www.acme.com/news/${n}` }))
let articles = known
let saved: string | undefined

vi.mock('drizzle-orm', () => ({ desc: vi.fn(), eq: vi.fn(), inArray: vi.fn() }))
vi.mock('@/lib/schema', () => ({ feedSources: { url: 'url' }, inputs: { rawContent: 'rawContent' }, settings: {} }))
vi.mock('@/lib/db', () => ({
  db: {
    select: (columns?: Record<string, unknown>) => ({
      from: () => Object.assign(Promise.resolve([{ url: feed.url }, { url: 'https://taken.com/rss' }]), {
        where: () => Object.assign(Promise.resolve([feed]), { orderBy: () => ({ limit: async () => (columns ? articles : []) }) }),
      }),
    }),
    query: { settings: { findFirst: async () => (saved === undefined ? undefined : { value: saved }) } },
    insert: () => ({ values: (v: { value: string }) => ({ onConflictDoUpdate: async () => { saved = v.value } }) }),
  },
}))
const { fetchFeed, findFeed, provider } = vi.hoisted(() => {
  const findFeed = vi.fn()
  return { fetchFeed: vi.fn(), findFeed, provider: { findFeed } as { findFeed?: typeof findFeed } }
})
vi.mock('@/lib/feed-fetch', () => ({ fetchFeed }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => provider }))

import { parseFoundFeeds } from '@/lib/llm/find-feed-prompt'
import { offerReplacements, samePublication } from '@/lib/source-doctor/replacement'

const NEW = 'https://raw.mirror.com/acme.xml'
const quiet: Finding = {
  id: `feed:${ID}:quiet`, sourceType: 'feeds', sourceName: 'RSS: Acme News', severity: 'warning', title: 'Nothing new since May 1, 2026',
  fix: { action: 'keep_quiet_feed', label: 'Keep following', params: { feedId: ID } },
  moreFixes: [{ action: 'remove_feed', label: 'Remove', params: { feedId: ID } }],
}
const story = (link: string, daysAgo: number, title = 'Something else entirely today') => ({ title, link, isoDate: new Date(Date.now() - daysAgo * DAY).toISOString() })
const live = [story('https://acme.com/news/9', 1), story('https://acme.com/news/8', 4), story('https://acme.com/news/2/', 60), story('https://acme.com/news/1?utm=x', 70)]

beforeEach(() => {
  articles = known
  saved = undefined
  provider.findFeed = findFeed
  findFeed.mockReset().mockResolvedValue([NEW])
  fetchFeed.mockReset().mockResolvedValue({ items: live })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('samePublication', () => {
  const old = known.map((k) => ({ title: k.rawContent.split('\n')[0], link: k.link }))
  it('goes by the articles, not the name', () => {
    expect(samePublication(old, live)).toBe('same')
    expect(samePublication(old, [{ title: 'New', link: 'https://acme.com/news/50' }])).toBe('site')
    expect(samePublication(old, [{ title: 'Acme News', link: 'https://acme-news.net/1' }])).toBeNull()
  })
  it('does not take a shared website for proof', () => {
    expect(samePublication([{ title: 'a', link: 'https://medium.com/acme/1' }], [{ title: 'b', link: 'https://medium.com/other/2' }])).toBeNull()
  })
})

describe('a feed that died', () => {
  it('is offered the new address first, with the old choices kept', async () => {
    const [finding] = await offerReplacements([quiet])
    expect(finding.fix).toEqual({ action: 'update_feed_url', label: 'Use the new address', params: { feedId: ID, url: NEW } })
    expect(finding.moreFixes?.map((f) => f.action)).toEqual(['keep_quiet_feed', 'remove_feed'])
    expect(finding.detail).toMatch(/Something else entirely today/)
    expect(finding.detail).toMatch(/Someone else keeps it/)
  })

  it.each([
    ['is not a feed', () => fetchFeed.mockRejectedValue(new Error('Not a feed'))],
    ['is quiet as well', () => fetchFeed.mockResolvedValue({ items: live.map((s) => ({ ...s, isoDate: new Date(Date.now() - 200 * DAY).toISOString() })) })],
    ['is another publication', () => fetchFeed.mockResolvedValue({ items: [story('https://else.com/1', 1)] })],
    ['is already followed', () => findFeed.mockResolvedValue(['https://taken.com/rss', feed.url])],
    ['points inward', () => findFeed.mockResolvedValue(['http://169.254.169.254/feed', 'http://localhost/feed'])],
  ])('is offered nothing when what was found %s', async (_, setUp) => {
    setUp()
    expect(await offerReplacements([quiet])).toEqual([quiet])
  })

  it('is searched for once in two weeks, but what was found is checked every time', async () => {
    await offerReplacements([quiet])
    expect((await offerReplacements([quiet]))[0].fix?.action).toBe('update_feed_url')
    expect(findFeed).toHaveBeenCalledTimes(1)
    fetchFeed.mockRejectedValue(new Error('gone'))
    expect(await offerReplacements([quiet])).toEqual([quiet])
    expect(findFeed).toHaveBeenCalledTimes(1)
    findFeed.mockClear()
    await offerReplacements([quiet], { now: Date.now() + 15 * DAY })
    expect(findFeed).toHaveBeenCalled()
  })

  it('is searched for a second time when the first addresses are no use', async () => {
    findFeed.mockResolvedValueOnce(['https://dead.com/feed']).mockResolvedValueOnce(['https://dead.com/feed', NEW])
    fetchFeed.mockImplementation(async (url: string) => {
      if (url === NEW) return { items: live }
      throw new Error('Status code 404')
    })
    expect((await offerReplacements([quiet]))[0].fix?.params?.url).toBe(NEW)
    expect(findFeed.mock.calls[1][0].tried).toEqual([{ url: 'https://dead.com/feed', why: expect.stringContaining('404') }])
    expect(fetchFeed).toHaveBeenCalledTimes(2)
  })

  it('is searched for again whenever a person asks, if nothing was found', async () => {
    findFeed.mockResolvedValue([])
    expect(await offerReplacements([quiet])).toEqual([quiet])
    findFeed.mockResolvedValue([NEW])
    expect(await offerReplacements([quiet])).toEqual([quiet])
    expect((await offerReplacements([quiet], { again: true }))[0].fix?.action).toBe('update_feed_url')
  })

  it('is searched for again the next day when the search failed', async () => {
    findFeed.mockRejectedValueOnce(new Error('overloaded'))
    const [failed] = await offerReplacements([quiet])
    expect(failed).toMatchObject({ fix: quiet.fix, detail: expect.stringMatching(/search for a new address failed/) })
    expect((await offerReplacements([quiet]))[0].fix?.action).toBe('update_feed_url')
  })

  it('is not searched for without a way to search, or to know the publication', async () => {
    articles = []
    await offerReplacements([quiet])
    expect(findFeed).not.toHaveBeenCalled()
    articles = known
    delete provider.findFeed
    expect(await offerReplacements([quiet])).toEqual([quiet])
  })

  it('leaves passing problems and feeds that already have an offer alone', async () => {
    const others = [{ ...quiet, id: `feed:${ID}:busy` }, { ...quiet, id: `feed:${ID}:quiet-topics` }, { ...quiet, fix: { action: 'update_feed_url' as const, label: 'x' } }]
    expect(await offerReplacements(others)).toEqual(others)
    expect(findFeed).not.toHaveBeenCalled()
  })
})

it('reads the last list in a reply', () => {
  expect(parseFoundFeeds('I saw [1] and ["https://a.com/x"]. Best:\n["https://b.com/rss", "https://b.com/rss"]')).toEqual(['https://b.com/rss'])
  expect(parseFoundFeeds('None. []')).toEqual([])
  expect(parseFoundFeeds('Sorry')).toEqual([])
})
