import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { findMany, lastRun, inserted, updated, structureLater, resolveAccountLink } = vi.hoisted(() => ({
  findMany: vi.fn(), lastRun: vi.fn(), updated: vi.fn(), inserted: vi.fn(), structureLater: vi.fn(), resolveAccountLink: vi.fn(),
}))
vi.mock('@/lib/db', () => ({
  db: {
    query: { inputs: { findMany }, syntheses: { findFirst: lastRun } },
    update: () => ({ set: (v: unknown) => ({ where: async () => void updated(v) }) }),
    insert: () => ({ values: (v: unknown) => { inserted(v); return { returning: async () => [{ id: 'new' }] } } }),
  },
}))
vi.mock('@/lib/schema', () => ({ inputs: { contentHash: 'content_hash', feedUrl: 'feed_url' }, syntheses: {} }))
vi.mock('drizzle-orm', () => ({ desc: () => null, inArray: (...a: unknown[]) => ({ inArray: a }), eq: (...a: unknown[]) => ({ eq: a }), or: (...a: unknown[]) => ({ or: a }) }))
vi.mock('@/lib/structure-later', () => ({ structureLater }))
vi.mock('@/lib/account-impact', () => ({ resolveAccountLink }))

import { POST } from '@/app/api/intake/paste/route'

const send = (body: object) =>
  POST(new NextRequest('http://localhost/api/intake/paste', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.resetAllMocks()
  findMany.mockResolvedValue([])
  resolveAccountLink.mockResolvedValue({ accountId: 'acme' })
})

describe('pasting feedback', () => {
  it('is linked to the customer who said it, and any link sent with it is ignored', async () => {
    expect((await send({ content: 'Too slow', source: 'support', contributor: 'a@acme.com', url: 'https://x.com/a' })).status).toBe(201)
    expect(inserted.mock.calls[0][0]).toMatchObject({ source: 'support', accountId: 'acme' })
    expect(inserted.mock.calls[0][0]).not.toHaveProperty('feedUrl')
    expect(inserted.mock.calls[0][0]).not.toHaveProperty('isFeedback')
  })

  it('still needs a contributor, and stays short', async () => {
    expect((await send({ content: 'Too slow', source: 'support' })).status).toBe(400)
    expect((await send({ content: 'x'.repeat(10_001), source: 'support', contributor: 'a' })).status).toBe(413)
  })
})

describe('pasting an article', () => {
  it('is saved as news, with its publisher and a clean link, and never as a customer', async () => {
    const res = await send({ content: 'AI is slow', source: 'url', contributor: 'The Economist', url: 'economist.com/ai?utm_source=x' })
    expect(res.status).toBe(201)
    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({ contributor: 'The Economist', isFeedback: false, feedUrl: 'https://economist.com/ai' }))
    expect(resolveAccountLink).not.toHaveBeenCalled()
    expect(structureLater).toHaveBeenCalledWith([expect.objectContaining({ source: 'url' })])
  })

  it('goes under its website when nobody says who published it', async () => {
    await send({ content: 'a', source: 'url', url: 'https://www.economist.com/ai' })
    await send({ content: 'b', source: 'url' })
    expect(inserted.mock.calls.map(([v]) => [v.contributor, v.feedUrl])).toEqual([['economist.com', 'https://www.economist.com/ai'], ['dashboard', null]])
  })

  it('refuses a link that is not a web page', async () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'not a link']) {
      expect((await send({ content: 'a', source: 'url', url })).status).toBe(400)
    }
    expect(inserted).not.toHaveBeenCalled()
  })

  it('may be longer than a comment, up to a limit', async () => {
    expect((await send({ content: 'x'.repeat(20_000), source: 'url' })).status).toBe(201)
    expect((await send({ content: 'x'.repeat(20_001), source: 'url' })).status).toBe(413)
  })

  it('is not added twice', async () => {
    findMany.mockResolvedValue([{ id: 'old', source: 'url', rawContent: '' }])
    expect((await send({ content: 'a', source: 'url', url: 'https://a.com/b' })).status).toBe(409)
    expect(JSON.stringify(findMany.mock.calls[0][0])).toContain('https://a.com/b')
  })

  describe('that a feed already has', () => {
    const item = { id: 'feed', source: 'rss', contributor: 'The Economist', stream: 'ai', contentHash: 'h', rawContent: 'AI is slow\n\nThe first lines', createdAt: new Date('2026-12-29') }
    const full = { content: 'The first lines and then all of the rest of it.', source: 'url', url: 'https://a.com/b' }

    it('completes it, so the next synthesis reads all of it and counts it once', async () => {
      findMany.mockResolvedValue([item])
      lastRun.mockResolvedValue({ createdAt: new Date('2026-12-28') })
      expect((await send(full)).status).toBe(201)
      const rawContent = `AI is slow\n\n${full.content}`
      expect(updated).toHaveBeenCalledWith({ rawContent, source: 'url', isFeedback: false, status: 'unprocessed' })
      expect(structureLater).toHaveBeenCalledWith([{ id: 'feed', content: rawContent, source: 'url', contributor: 'The Economist', keepStream: true }])
      expect(inserted).not.toHaveBeenCalled()
    })

    it('adds it as new when a synthesis has already read the short one', async () => {
      findMany.mockResolvedValue([item])
      lastRun.mockResolvedValue({ createdAt: new Date('2026-12-30') })
      expect((await send(full)).status).toBe(201)
      expect(updated).not.toHaveBeenCalled()
      expect(inserted).toHaveBeenCalledOnce()
    })

    it('refuses one that adds nothing', async () => {
      findMany.mockResolvedValue([item])
      expect((await send({ ...full, content: 'AI is slow' })).status).toBe(409)
      expect(updated).not.toHaveBeenCalled()
    })
  })
})
