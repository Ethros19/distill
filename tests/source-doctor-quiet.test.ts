import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(Date.now() - days * DAY)
const base = { id: ID, name: 'Acme', url: 'https://x.test/feed', enabled: true, topics: null as unknown, lastError: null, lastPolledAt: new Date(), createdAt: new Date(0) }
let row = base
let lastSaved = ago(200)
let saved: string | undefined

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => Object.assign(Promise.resolve([row]), { where: () => ({ groupBy: async () => [{ feedId: ID, last: lastSaved }] }) }) }),
    query: {
      feedSources: { findFirst: async () => row },
      settings: { findFirst: async () => (saved === undefined ? undefined : { value: saved }) },
    },
    insert: () => ({ values: (v: { key: string; value: string }) => ({ onConflictDoUpdate: async () => { if (v.key === 'feeds_kept_quiet') saved = v.value } }) }),
  },
}))
vi.mock('@/lib/granola', () => ({}))
vi.mock('@/lib/structure-later', () => ({ structureNow: vi.fn() }))
vi.mock('@/lib/feed-poller', () => ({ pollAndRecord: vi.fn(), removeFeed: vi.fn() }))
const fetchFeed = vi.fn()
vi.mock('@/lib/feed-fetch', () => ({ FEED_HEADERS: {}, isFeed: async (body: string) => body === '<rss/>', fetchFeed: (...a: unknown[]) => fetchFeed(...a) }))

import { POST } from '@/app/api/sources/doctor/fix/route'
import { checkFeeds } from '@/lib/source-doctor/checks'
import { rhythmOf } from '@/lib/source-doctor/quiet'

const articles = (days: number[], categories?: string[]) => days.map((d) => ({ isoDate: ago(d).toISOString(), categories }))
const weekly = (from: number) => articles(Array.from({ length: 10 }, (_, i) => from + i * 7))

beforeEach(() => {
  row = base
  lastSaved = ago(200)
  saved = undefined
  fetchFeed.mockReset().mockResolvedValue({ items: weekly(200) })
  vi.stubGlobal('fetch', async (url: string) => Object.defineProperty(new Response('<html></html>'), 'url', { value: url }))
})

describe('rhythmOf', () => {
  const quiet = (days: number[]) => rhythmOf(days.map(ago))?.quiet
  it("goes by the publication's own habits", () => {
    expect(quiet([22, 29, 36, 43])).toBe(false) // weekly, on a holiday break
    expect(quiet([35, 42, 49, 56])).toBe(true)
    expect(quiet([100, 190, 280, 370])).toBe(false) // four times a year
  })
  it('waits longer when there are too few to tell, and ignores dates in the future', () => {
    expect(quiet([60])).toBe(false)
    expect(quiet([100])).toBe(true)
    expect(quiet([-200, 100, 107, 114])).toBe(true)
    expect(rhythmOf([])).toBeNull()
  })
})

describe('a feed that loads but brings nothing', () => {
  it('is reported with when it stopped and how often it used to publish', async () => {
    const [finding] = await checkFeeds()
    expect(finding).toMatchObject({ id: `feed:${ID}:quiet`, severity: 'warning', fix: { action: 'keep_quiet_feed' } })
    expect(finding.title).toMatch(/^Nothing new since /)
    expect(finding.detail).toContain('about every week')
  })

  it('is not even fetched when it brought something this month', async () => {
    lastSaved = ago(5)
    expect(await checkFeeds()).toEqual([])
    expect(fetchFeed).not.toHaveBeenCalled()
  })

  it('offers a newer feed on the same site', async () => {
    vi.stubGlobal('fetch', async (url: string) => Object.defineProperty(new Response(url === 'https://x.test/rss.xml' ? '<rss/>' : '<html></html>'), 'url', { value: url }))
    fetchFeed.mockImplementation(async (url: string) => ({ items: url.endsWith('rss.xml') ? weekly(1) : weekly(200) }))
    expect((await checkFeeds())[0].fix).toMatchObject({ action: 'update_feed_url', params: { url: 'https://x.test/rss.xml' } })
  })

  it('says so when only the chosen topics are quiet', async () => {
    row = { ...base, topics: { mode: 'only', names: ['Prices'] } }
    fetchFeed.mockResolvedValue({ items: articles([1, 2, 3], ['Weather']) })
    expect((await checkFeeds())[0].title).toMatch(/nothing on the topics/)
    fetchFeed.mockResolvedValue({ items: articles([1, 2, 3], ['Prices']) })
    expect(await checkFeeds()).toEqual([])
  })

  it('is left alone after "Keep following", until it has published again', async () => {
    const press = (action: string) => POST(new NextRequest('http://x.test', { method: 'POST', body: JSON.stringify({ action, params: { feedId: ID } }) }))
    expect((await press('toString')).status).toBe(422)
    expect((await press('keep_quiet_feed')).status).toBe(200)
    expect(await checkFeeds()).toEqual([])
    lastSaved = ago(1)
    await checkFeeds()
    lastSaved = ago(200)
    expect(await checkFeeds()).toHaveLength(1)
  })
})
