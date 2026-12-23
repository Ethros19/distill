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

import { pollAllDueFeeds, storyText } from '@/lib/feed-poller'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))

describe('pollAllDueFeeds', () => {
  it('polls every feed, five at a time, and carries on past a failure', async () => {
    feeds.push(...Array.from({ length: 12 }, (_, i) => ({ id: String(i), name: `f${i}`, url: i === 3 ? 'bad' : 'ok' })))
    expect(await pollAllDueFeeds()).toEqual({ feedsPolled: 11, newItems: 0, errors: ['f3: down'] })
    expect(state.peak).toBe(5)
  })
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
