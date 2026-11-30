import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockFindFirst = vi.fn()
const mockInsertValues = vi.fn()
const mockReceivingGet = vi.fn()
const mockStructureInput = vi.fn()

vi.mock('@/lib/db', () => ({
  db: {
    query: { inputs: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals)
        return { returning: async () => [{ id: 'new-input-id' }] }
      },
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  },
}))

vi.mock('@/lib/schema', () => ({
  inputs: { id: 'id', contentHash: 'content_hash', feedUrl: 'feed_url' },
}))

vi.mock('drizzle-orm', () => ({
  eq: (...args: unknown[]) => ({ eq: args }),
  or: (...args: unknown[]) => ({ or: args }),
}))

vi.mock('resend', () => ({
  Resend: class {
    webhooks = { verify: () => true }
    emails = { receiving: { get: (...args: unknown[]) => mockReceivingGet(...args) } }
  },
}))

vi.mock('@/lib/structurer', () => ({
  structureInput: (...args: unknown[]) => mockStructureInput(...args),
}))

vi.mock('@/lib/providers/anthropic', () => ({
  AnthropicProvider: class {},
}))

import { POST } from '@/app/api/webhooks/resend/route'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const POSTED_AT = Date.UTC(2026, 10, 25, 14, 0, 0)
const ID = ((BigInt(POSTED_AT) << BigInt(22)) + BigInt(77)).toString()
const CANONICAL = `https://www.linkedin.com/feed/update/urn:li:activity:${ID}/`

function webhookRequest(from: string, subject: string) {
  return new NextRequest('http://localhost/api/webhooks/resend', {
    method: 'POST',
    headers: {
      'svix-id': 'msg_1',
      'svix-timestamp': String(Math.floor(Date.now() / 1000)),
      'svix-signature': 'v1,sig',
    },
    body: JSON.stringify({
      type: 'email.received',
      data: { id: 'email_1', from, to: ['intake@example.com'], subject },
    }),
  })
}

const LINKEDIN_BODY = [
  'Jane Doe posted:',
  "Budgets eat a third of every producer's week...",
  `View post: https://www.linkedin.com/comm/feed/update/urn:li:activity:${ID}?midToken=AQ&trk=eml`,
  '',
  'This email was intended for You (Founder)',
  'Unsubscribe: https://www.linkedin.com/comm/psettings/email-unsubscribe?x=1',
].join('\n')

beforeEach(() => {
  vi.clearAllMocks()
  mockFindFirst.mockResolvedValue(undefined)
  mockStructureInput.mockResolvedValue({
    summary: 's',
    type: 'observation',
    themes: [],
    urgency: 1,
    confidence: 1,
    is_feedback: false,
  })
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/webhooks/resend with LinkedIn notifications', () => {
  it('stores a LinkedIn notification as a LinkedIn input with its post link and date', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: LINKEDIN_BODY } })

    const res = await POST(webhookRequest('LinkedIn <notifications-noreply@linkedin.com>', 'Jane Doe posted'))
    expect(res.status).toBe(200)

    const inserted = mockInsertValues.mock.calls[0][0]
    expect(inserted).toMatchObject({
      source: 'linkedin',
      contributor: 'LinkedIn notification',
      isFeedback: false,
      feedUrl: CANONICAL,
      publishedAt: new Date(POSTED_AT),
    })
    expect(inserted.rawContent).toContain('Jane Doe posted')
    expect(inserted.rawContent).toContain(CANONICAL)
    expect(inserted.rawContent).not.toMatch(/Unsubscribe|intended for|midToken/)
    expect(mockStructureInput).toHaveBeenCalledWith(
      inserted.rawContent,
      'linkedin',
      'LinkedIn notification',
      expect.anything(),
    )
  })

  it('recognises a notification the user forwarded', async () => {
    mockReceivingGet.mockResolvedValue({
      data: {
        text: `---------- Forwarded message ---------\nFrom: LinkedIn <notifications-noreply@linkedin.com>\n\n${LINKEDIN_BODY}`,
      },
    })
    await POST(webhookRequest('me@example.com', 'Fwd: Jane Doe posted'))
    expect(mockInsertValues.mock.calls[0][0].source).toBe('linkedin')
  })

  it('dedups against the same post added by hand', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: LINKEDIN_BODY } })
    mockFindFirst.mockResolvedValue({ id: 'pasted-earlier' })

    const res = await POST(webhookRequest('notifications-noreply@linkedin.com', 'Jane Doe posted'))
    const data = await res.json()
    expect(data).toEqual({ status: 'duplicate', existingId: 'pasted-earlier' })
    expect(JSON.stringify(mockFindFirst.mock.calls[0][0])).toContain(CANONICAL)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('stores a forwarded newsletter issue with its article link, credited to its author', async () => {
    const article = 'https://www.linkedin.com/pulse/budgets-are-broken-jane-doe-w19ye/'
    mockReceivingGet.mockResolvedValue({
      data: {
        text: [
          '----- Original message -----',
          'From: Jane Doe via LinkedIn <newsletters-noreply@linkedin.com>',
          'Subject: Budgets are broken',
          '',
          'Budgets are broken <https://www.linkedin.com/comm/pulse/budgets-are-broken-jane-doe-w19ye?lipi=x&trk=eml>',
          'My network hates spreadsheets.',
          'This email was intended for You',
        ].join('\n'),
      },
    })

    await POST(webhookRequest('pat@example.com', 'Fwd: Budgets are broken'))
    const inserted = mockInsertValues.mock.calls[0][0]
    expect(inserted).toMatchObject({
      source: 'linkedin',
      contributor: 'Jane Doe',
      feedUrl: article,
      publishedAt: null,
    })
    expect(inserted.rawContent).toContain('My network hates spreadsheets.')
    expect(JSON.stringify(mockFindFirst.mock.calls[0][0])).toContain(article)
  })

  it('leaves ordinary email exactly as before', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'The export button is broken.' } })

    await POST(webhookRequest('pat@customer.example', 'Bug'))
    const inserted = mockInsertValues.mock.calls[0][0]
    expect(inserted).toEqual({
      rawContent: 'Bug\n\nThe export button is broken.',
      source: 'email',
      contributor: 'pat@customer.example',
      contentHash: expect.any(String),
      status: 'unprocessed',
    })
  })
})
