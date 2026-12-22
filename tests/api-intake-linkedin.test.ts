import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockFindFirst = vi.fn()
const mockInsertValues = vi.fn()
const mockUpdateSet = vi.fn()
const mockResolveAccountLink = vi.fn()

vi.mock('@/lib/db', () => ({
  db: {
    query: { inputs: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals)
        return { returning: async () => [{ id: 'new-input-id' }] }
      },
    }),
    update: () => ({
      set: (vals: unknown) => {
        mockUpdateSet(vals)
        return { where: async () => undefined }
      },
    }),
  },
}))

vi.mock('@/lib/schema', () => ({
  inputs: { id: 'id', contentHash: 'content_hash', feedUrl: 'feed_url' },
}))

vi.mock('drizzle-orm', () => ({
  eq: (...args: unknown[]) => ({ eq: args }),
  or: (...args: unknown[]) => ({ or: args }),
}))

const mockStructureInput = vi.fn()
// Outside a real request `after` throws, so run its work straight away
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => void work(),
}))
vi.mock('@/lib/structurer', () => ({
  structureInput: (...args: unknown[]) => mockStructureInput(...args),
}))

vi.mock('@/lib/llm/provider-factory', () => ({
  getLLMProviderAsync: async () => ({ name: 'mock' }),
}))

vi.mock('@/lib/account-impact', () => ({
  resolveAccountLink: (...args: unknown[]) => mockResolveAccountLink(...args),
}))

import { POST as linkedInPOST } from '@/app/api/intake/linkedin/route'
import { POST as urlPOST } from '@/app/api/intake/url/route'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const POSTED_AT = Date.UTC(2026, 10, 20, 9, 30, 0)
const ID = ((BigInt(POSTED_AT) << BigInt(22)) + BigInt(4321)).toString()
const POST_URL = `https://www.linkedin.com/posts/jane-doe-3b54a0b_budgets-activity-${ID}-AbCd?utm_source=share`
const CANONICAL = `https://www.linkedin.com/feed/update/urn:li:activity:${ID}/`

function jsonRequest(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const fetchSpy = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  mockFindFirst.mockResolvedValue(undefined)
  mockResolveAccountLink.mockResolvedValue({})
  mockStructureInput.mockResolvedValue({
    summary: 's',
    type: 'observation',
    themes: ['budgets'],
    urgency: 2,
    confidence: 0.9,
    is_feedback: false,
    stream: null,
  })
  vi.stubGlobal('fetch', fetchSpy)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// POST /api/intake/linkedin
// ---------------------------------------------------------------------------

describe('POST /api/intake/linkedin', () => {
  it('stores a pasted post as a LinkedIn input, linked, dated and attributed', async () => {
    const res = await linkedInPOST(
      jsonRequest('/api/intake/linkedin', {
        url: POST_URL,
        text: "Budgets eat a third of every producer's week.\nLike\nComment",
      }),
    )
    const data = await res.json()

    expect(res.status).toBe(201)
    expect(data).toMatchObject({
      id: 'new-input-id',
      author: 'Jane Doe',
      url: CANONICAL,
      publishedAt: new Date(POSTED_AT).toISOString(),
    })

    const inserted = mockInsertValues.mock.calls[0][0]
    expect(inserted).toMatchObject({
      source: 'linkedin',
      contributor: 'Jane Doe',
      isFeedback: false,
      feedUrl: CANONICAL,
      publishedAt: new Date(POSTED_AT),
      status: 'unprocessed',
    })
    expect(inserted.rawContent).toBe(
      `LinkedIn post by Jane Doe\nSource: ${CANONICAL}\n\nBudgets eat a third of every producer's week.`,
    )
    expect(mockStructureInput).toHaveBeenCalledWith(inserted.rawContent, 'linkedin', 'Jane Doe', { name: 'mock' })
  })

  it('never fetches LinkedIn', async () => {
    await linkedInPOST(jsonRequest('/api/intake/linkedin', { url: POST_URL, text: 'Post text' }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('prefers an author the user typed over the one in the link', async () => {
    await linkedInPOST(
      jsonRequest('/api/intake/linkedin', { url: POST_URL, text: 'Post text', author: 'Dr Jane Doe' }),
    )
    expect(mockInsertValues.mock.calls[0][0].contributor).toBe('Dr Jane Doe')
  })

  it('links a post to the customer account its author matches', async () => {
    mockResolveAccountLink.mockResolvedValue({ accountId: 'acct-1', accountMatchedBy: 'name' })
    await linkedInPOST(jsonRequest('/api/intake/linkedin', { url: POST_URL, text: 'Post text', author: 'Acme Corp' }))
    expect(mockResolveAccountLink).toHaveBeenCalledWith('Acme Corp')
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ accountId: 'acct-1', accountMatchedBy: 'name' })
  })

  it('accepts text without a link', async () => {
    const res = await linkedInPOST(jsonRequest('/api/intake/linkedin', { text: 'Post text' }))
    expect(res.status).toBe(201)
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({
      contributor: 'LinkedIn',
      feedUrl: null,
      publishedAt: null,
    })
  })

  it('rejects a profile activity page with an explanation', async () => {
    const res = await linkedInPOST(
      jsonRequest('/api/intake/linkedin', {
        url: 'https://www.linkedin.com/in/jane-doe-3b54a0b/recent-activity/all/',
        text: 'Post text',
      }),
    )
    const data = await res.json()
    expect(res.status).toBe(400)
    expect(data.error).toMatch(/activity page/)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('requires post text', async () => {
    const res = await linkedInPOST(jsonRequest('/api/intake/linkedin', { url: POST_URL, text: 'Like\nComment' }))
    expect(res.status).toBe(400)
  })

  it('rejects text over 10,000 characters', async () => {
    const res = await linkedInPOST(jsonRequest('/api/intake/linkedin', { text: 'x'.repeat(10_001) }))
    expect(res.status).toBe(413)
  })

  it('returns 409 when the post is already stored (matched by id or link)', async () => {
    mockFindFirst.mockResolvedValue({ id: 'existing-id' })
    const res = await linkedInPOST(jsonRequest('/api/intake/linkedin', { url: POST_URL, text: 'Different text' }))
    const data = await res.json()
    expect(res.status).toBe(409)
    expect(data.existingId).toBe('existing-id')
    expect(JSON.stringify(mockFindFirst.mock.calls[0][0])).toContain(CANONICAL)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('returns 400 for a malformed body', async () => {
    const req = new NextRequest('http://localhost/api/intake/linkedin', { method: 'POST', body: '{nope' })
    expect((await linkedInPOST(req)).status).toBe(400)
  })
})

// ---------------------------------------------------------------------------
// POST /api/intake/url: LinkedIn links are never fetched
// ---------------------------------------------------------------------------

describe('POST /api/intake/url with LinkedIn links', () => {
  it('hands a LinkedIn post link to the paste flow without fetching', async () => {
    const res = await urlPOST(jsonRequest('/api/intake/url', { url: POST_URL }))
    const data = await res.json()
    expect(res.status).toBe(422)
    expect(data.linkedin).toBe('post')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('explains that a profile activity page cannot be followed, without fetching', async () => {
    const res = await urlPOST(
      jsonRequest('/api/intake/url', { url: 'https://www.linkedin.com/in/jane-doe-3b54a0b/recent-activity/all/' }),
    )
    const data = await res.json()
    expect(res.status).toBe(422)
    expect(data.linkedin).toBe('profile')
    expect(data.error).toMatch(/notification emails/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('still fetches ordinary links', async () => {
    fetchSpy.mockResolvedValue(new Response('<title>T</title><article>' + 'word '.repeat(50) + '</article>', { status: 200 }))
    const res = await urlPOST(jsonRequest('/api/intake/url', { url: 'https://example.com/article' }))
    expect(res.status).toBe(201)
    expect(fetchSpy).toHaveBeenCalled()
  })
})
