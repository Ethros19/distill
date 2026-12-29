import { describe, it, expect, vi, beforeEach } from 'vitest'

const probeFeed = vi.fn()
const findNearbyFeed = vi.fn()
const fetchFeed = vi.fn()
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/chat/tools', () => ({ getWorkspaceProfile: vi.fn() }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: vi.fn() }))
vi.mock('@/lib/stream-config', () => ({ getStreams: vi.fn() }))
vi.mock('@/lib/feed-fetch', () => ({ fetchFeed: (...a: unknown[]) => fetchFeed(...a) }))
vi.mock('@/lib/source-doctor/checks', () => ({
  probeFeed: (...a: unknown[]) => probeFeed(...a),
  findNearbyFeed: (...a: unknown[]) => findNearbyFeed(...a),
}))

import { isPublicUrl } from '@/lib/public-url'
import { checkSuggestion } from '@/lib/source-suggestions'
import { parseSuggestions } from '@/lib/llm/suggest-prompt'

const item = (days: number) => ({ title: 'Story', isoDate: new Date(Date.now() - days * 86_400_000).toISOString() })
const suggestion = { name: 'Acme News', url: 'https://acme.com/', category: 'events', reason: 'Covers events' }

beforeEach(() => {
  probeFeed.mockReset().mockResolvedValue({ kind: 'discovered', url: 'https://acme.com/rss.xml' })
  findNearbyFeed.mockReset()
  fetchFeed.mockReset().mockResolvedValue({ items: [item(90), item(2)] })
})

describe('checkSuggestion', () => {
  it('returns the real feed address and matches the category', async () => {
    const out = await checkSuggestion(suggestion, [], ['Events'])
    expect(out).toMatchObject({ url: 'https://acme.com/rss.xml', category: 'Events', latest: { title: 'Story' } })
  })

  it('drops feeds already followed, gone quiet, or not found', async () => {
    expect(await checkSuggestion(suggestion, ['http://www.acme.com/rss.xml/'], [])).toBeNull()
    fetchFeed.mockResolvedValue({ items: [item(200)] })
    expect(await checkSuggestion(suggestion, [], [])).toBeNull()
    probeFeed.mockResolvedValue({ kind: 'failed', error: 'HTTP 404' })
    findNearbyFeed.mockResolvedValue(null)
    expect(await checkSuggestion(suggestion, [], [])).toBeNull()
  })

  it('never requests a private address', async () => {
    for (const url of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://db.internal/', 'file:///etc/passwd']) {
      expect(isPublicUrl(url)).toBe(false)
      expect(await checkSuggestion({ ...suggestion, url }, [], [])).toBeNull()
    }
    expect(probeFeed).not.toHaveBeenCalled()
  })
})

describe('parseSuggestions', () => {
  it('reads JSON wrapped in prose and skips malformed entries', () => {
    const text = 'Here you go [1]:\n```json\n[{"name":"A","url":"https://a.com","category":"X","reason":"r"},{"name":"B","url":"not a url","reason":"r"}]\n```'
    expect(parseSuggestions(text).map((s) => s.name)).toEqual(['A'])
    expect(parseSuggestions('No ideas, sorry.')).toEqual([])
  })
})
