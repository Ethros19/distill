import { beforeEach, describe, expect, it, vi } from 'vitest'

const { feeds, state } = vi.hoisted(() => ({ feeds: [] as { id: string; name: string; url: string }[], state: { running: 0, peak: 0 } }))
vi.mock('@/lib/schema', () => ({ feedSources: { id: 'id' }, inputs: {} }))
vi.mock('drizzle-orm', () => ({ eq: vi.fn(), inArray: vi.fn() }))
vi.mock('@/lib/structure-later', () => ({ structureLater: vi.fn() }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/stream-utils', () => ({ categoryToStream: () => null }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => feeds }) }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  },
}))
vi.mock('@/lib/feed-fetch', () => ({
  FEED_TIMEOUT_MS: 1000,
  fetchFeed: async (url: string) => {
    state.peak = Math.max(state.peak, ++state.running)
    await new Promise((r) => setTimeout(r, 2))
    state.running--
    if (url === 'bad') throw new Error('down')
    return { items: [] }
  },
}))

import { pollAllDueFeeds, storiesToTake, storyText, withoutBacklog } from '@/lib/feed-poller'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))

describe('pollAllDueFeeds', () => {
  it('polls every feed, five at a time, and carries on past a failure', async () => {
    feeds.push(...Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `f${i}`, url: i === 3 ? 'bad' : 'ok' })))
    expect(await pollAllDueFeeds()).toEqual({ feedsPolled: 11, newItems: 0, errors: ['f3: down'] })
    expect(state.peak).toBe(5)
  })
})

describe('storiesToTake', () => {
  const now = Date.parse('2026-12-23T12:00:00Z')
  const story = (n: number, topic: string, daysAgo: number) => ({ title: `s${n}`, categories: [topic], isoDate: new Date(now - daysAgo * 86_400_000).toISOString() })
  const only = { mode: 'only' as const, names: ['Tech'] }

  it('takes the newest 50 when no topics are chosen', () => {
    const items = Array.from({ length: 60 }, (_, i) => story(i, 'Politics', 0))
    expect(storiesToTake(items, null, now)).toEqual(items.slice(0, 50))
  })
  it('looks past the newest 50 for this week’s stories on a topic, but not older ones', () => {
    const items = [...Array.from({ length: 55 }, (_, i) => story(i, 'Politics', 1)), story(55, 'Tech', 6), story(56, 'Tech', 8)]
    expect(storiesToTake(items, only, now).map((s) => s.title)).toEqual(['s55'])
  })
  it('never takes more than 50', () => {
    expect(storiesToTake(Array.from({ length: 80 }, (_, i) => story(i, 'Tech', 1)), only, now)).toHaveLength(50)
  })
  it('doesn’t trust a missing or broken date past the newest 50', () => {
    const items = [...Array.from({ length: 50 }, (_, i) => story(i, 'Politics', 1)), { title: 'x', categories: ['Tech'] }, { title: 'y', categories: ['Tech'], isoDate: 'soon' }]
    expect(storiesToTake(items, only, now)).toEqual([])
  })
})

it('leaves out articles from before the last month, but keeps ones without a clear date', () => {
  const now = Date.parse('2026-12-29')
  const items = [{ isoDate: '2026-12-20' }, { isoDate: '2026-10-01' }, { isoDate: 'soon' }, {}]
  expect(withoutBacklog(items, now)).toEqual([items[0], items[2], items[3]])
})

describe('storyText', () => {
  it('saves the whole article when the feed carries it', () => {
    expect(storyText({ title: 'Big news', contentSnippet: 'A teaser.', 'content:encodedSnippet': 'The whole  article.\n \n\n\nWith detail.' })).toBe('Big news\n\nThe whole article.\n\nWith detail.')
  })
  it('keeps the teaser when that is all there is, or it says more', () => {
    expect(storyText({ title: 'T', contentSnippet: 'A teaser.' })).toBe('T\n\nA teaser.')
    expect(storyText({ title: 'T', contentSnippet: 'A longer teaser.', 'content:encodedSnippet': 'Read more' })).toBe('T\n\nA longer teaser.')
  })
  it('stops at a sensible length', () => {
    expect(storyText({ 'content:encodedSnippet': 'word '.repeat(10_000) })).toHaveLength(20_000)
  })
})
