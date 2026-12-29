import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
const feed = { id: ID, name: 'Acme', url: 'https://x.test/feed', enabled: false, lastError: null as string | null, lastPolledAt: new Date(), createdAt: new Date(0) }
let row = feed
let saved: string | undefined
const updates: unknown[] = []

vi.mock('@/lib/db', () => ({
  db: {
    // The second kind of read asks when each feed last brought something
    select: () => ({ from: () => Object.assign(Promise.resolve([row]), { where: () => ({ groupBy: async () => [{ feedId: ID, last: new Date() }] }) }) }),
    query: {
      feedSources: { findFirst: async () => row },
      settings: { findFirst: async () => (saved === undefined ? undefined : { value: saved }) },
    },
    insert: () => ({ values: (v: { value: string }) => ({ onConflictDoUpdate: async () => { saved = v.value } }) }),
    update: () => ({ set: (v: unknown) => ({ where: async () => { updates.push(v) } }) }),
  },
}))
vi.mock('@/lib/granola', () => ({}))
vi.mock('@/lib/structure-later', () => ({ structureNow: vi.fn() }))
const fetchFeed = vi.fn()
vi.mock('@/lib/feed-fetch', () => ({ FEED_HEADERS: {}, isFeed: async () => true, fetchFeed: (...a: unknown[]) => fetchFeed(...a) }))
const pollAndRecord = vi.fn()
vi.mock('@/lib/feed-poller', () => ({ pollAndRecord: (...a: unknown[]) => pollAndRecord(...a), removeFeed: vi.fn() }))

import { checkFeeds } from '@/lib/source-doctor/checks'
import { applyFix } from '@/lib/source-doctor/fixes'

beforeEach(() => {
  row = feed
  saved = undefined
  updates.length = 0
  fetchFeed.mockReset().mockResolvedValue({})
  pollAndRecord.mockReset()
  vi.stubGlobal('fetch', async (url: string) => Object.defineProperty(new Response('<rss/>'), 'url', { value: url }))
})

describe('sources that are off', () => {
  it('are suggested when they work, and not mentioned when they do not', async () => {
    expect((await checkFeeds()).map((f) => f.id)).toEqual([`feed:${ID}:works-off`])
    fetchFeed.mockRejectedValue(new Error('Status code 503'))
    expect(await checkFeeds()).toEqual([])
  })

  it('are suggested, not called broken, when a dead one comes back', async () => {
    row = { ...feed, lastError: 'Status code 404' }
    expect((await checkFeeds()).map((f) => f.id)).toEqual([`feed:${ID}:works-off`])
  })

  it('are not suggested again after "Leave off", until they have been on', async () => {
    await applyFix('keep_feed_off', { feedId: ID })
    expect(await checkFeeds()).toEqual([])
    row = { ...feed, enabled: true }
    await checkFeeds()
    row = feed
    expect(await checkFeeds()).toHaveLength(1)
  })

  it('turn on only if the first poll works', async () => {
    pollAndRecord.mockResolvedValue({ ok: false, error: 'Status code 403' })
    expect((await applyFix('enable_feed', { feedId: ID })).ok).toBe(false)
    expect(updates).toEqual([])
    pollAndRecord.mockResolvedValue({ ok: true, newItems: 2 })
    expect(await applyFix('enable_feed', { feedId: ID })).toEqual({ ok: true, message: 'Turned on. 2 new items' })
    expect(updates).toEqual([{ enabled: true }])
  })
})
