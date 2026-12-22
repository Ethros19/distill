import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import crypto from 'crypto'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockFindFirst = vi.fn()
const mockInsertValues = vi.fn()
const mockReceivingGet = vi.fn()
const mockStructureInput = vi.fn()
const mockAttachmentsList = vi.fn()
const fetchSpy = vi.fn()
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
    emails = {
      receiving: {
        get: (...args: unknown[]) => mockReceivingGet(...args),
        attachments: { list: (...args: unknown[]) => mockAttachmentsList(...args) },
      },
    }
  },
}))

// Outside a real request `after` throws, so run its work straight away
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => void work(),
}))
vi.mock('@/lib/structurer', () => ({
  structureInput: (...args: unknown[]) => mockStructureInput(...args),
}))

vi.mock('@/lib/llm/provider-factory', () => ({
  getLLMProviderAsync: async () => ({}),
}))

const mockEmailConfig = vi.fn()
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: () => mockEmailConfig() }))

vi.mock('@/lib/account-impact', () => ({
  resolveAccountLink: (...args: unknown[]) => mockResolveAccountLink(...args),
}))

import { afterEach } from 'vitest'
import { POST } from '@/app/api/webhooks/resend/route'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const POSTED_AT = Date.UTC(2026, 10, 25, 14, 0, 0)
const ID = ((BigInt(POSTED_AT) << BigInt(22)) + BigInt(77)).toString()
const CANONICAL = `https://www.linkedin.com/feed/update/urn:li:activity:${ID}/`
const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex')

/** Resend's id for a received email (what its Received Emails API takes) */
const EMAIL_ID = '89aaf3d3-0ede-4d6e-b287-d70e9bb6fd39'
/** The email's own Message-ID header, which Resend's API rejects */
const MESSAGE_ID = '<CAF1234abcd@mail.example.com>'

/** An email.received event shaped the way Resend sends it */
function webhookRequest(from: string, subject: string, data: Record<string, unknown> = {}) {
  return new NextRequest('http://localhost/api/webhooks/resend', {
    method: 'POST',
    headers: {
      'svix-id': 'msg_1',
      'svix-timestamp': String(Math.floor(Date.now() / 1000)),
      'svix-signature': 'v1,sig',
    },
    body: JSON.stringify({
      type: 'email.received',
      created_at: '2026-11-30T13:48:35.268Z',
      data: {
        email_id: EMAIL_ID,
        created_at: '2026-11-30T13:48:35.268Z',
        from,
        to: ['intake@example.com'],
        subject,
        message_id: MESSAGE_ID,
        attachments: [],
        ...data,
      },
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
  mockEmailConfig.mockResolvedValue({ apiKey: 're_test', webhookSecret: 'whsec_test' })
  mockFindFirst.mockResolvedValue(undefined)
  mockAttachmentsList.mockResolvedValue({ data: { object: 'list', has_more: false, data: [] } })
  vi.stubGlobal('fetch', fetchSpy)
  mockResolveAccountLink.mockResolvedValue({})
  mockStructureInput.mockResolvedValue({
    summary: 's',
    type: 'observation',
    themes: [],
    urgency: 1,
    confidence: 1,
    is_feedback: false,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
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

  it('links an email to the customer account its sender belongs to', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'The export button is broken.' } })
    mockResolveAccountLink.mockResolvedValue({ accountId: 'acct-1', accountMatchedBy: 'domain' })

    await POST(webhookRequest('pat@customer.example', 'Bug'))
    expect(mockResolveAccountLink).toHaveBeenCalledWith('pat@customer.example')
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({ accountId: 'acct-1', accountMatchedBy: 'domain' })
  })

  it('unpacks a bulk forward: each attached email becomes its own input, and the empty wrapper is not stored', async () => {
    const eml = (from: string, subject: string, text: string) =>
      [
        `From: ${from}`,
        'To: Pat Example <pat@example.com>',
        `Subject: ${subject}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        text,
      ].join('\r\n')

    mockReceivingGet.mockResolvedValue({ data: { text: '', html: '<html><body><div><br></div></body></html>' } })
    mockAttachmentsList.mockResolvedValue({
      data: {
        object: 'list',
        has_more: false,
        data: [
          { filename: 'Budgets are broken.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a1' },
          { filename: 'photo.png', content_type: 'image/png', download_url: 'https://cdn.example/a2' },
          { filename: 'Roundup.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a3' },
        ],
      },
    })
    fetchSpy.mockImplementation(async (url: string) => {
      if (url.endsWith('/a1')) {
        return new Response(eml(
          'Jane Doe via LinkedIn <newsletters-noreply@linkedin.com>',
          'Budgets are broken',
          'My network hates spreadsheets.\nRead on LinkedIn <https://www.linkedin.com/comm/pulse/budgets-are-broken-jane-doe-w19ye?trk=eml>\nUnsubscribe: https://www.linkedin.com/comm/psettings/x',
        ))
      }
      if (url.endsWith('/a3')) {
        return new Response(eml('News <news@example.com>', 'Event industry roundup', 'Venues are booked solid.'))
      }
      throw new Error(`unexpected fetch ${url}`)
    })

    const res = await POST(webhookRequest('pat@example.com', 'LinkedIn'))
    const data = await res.json()

    expect(fetchSpy).toHaveBeenCalledTimes(2) // the picture is not downloaded
    expect(mockInsertValues).toHaveBeenCalledTimes(2)
    expect(data.status).toBe('ok')
    expect(data.inputs).toHaveLength(2)

    // Attached emails are read a few at a time, so they may be stored in any order.
    const stored = mockInsertValues.mock.calls.map((c) => c[0])
    const newsletter = stored.find((v) => v.source === 'linkedin')
    const other = stored.find((v) => v.source === 'email')
    expect(newsletter).toMatchObject({
      source: 'linkedin',
      contributor: 'Jane Doe',
      feedUrl: 'https://www.linkedin.com/pulse/budgets-are-broken-jane-doe-w19ye/',
    })
    expect(newsletter.rawContent).toMatch(/^Budgets are broken\n\nMy network hates spreadsheets\./)
    expect(newsletter.rawContent).not.toContain('Unsubscribe')
    expect(other).toMatchObject({
      source: 'email',
      contributor: 'News <news@example.com>',
      rawContent: 'Event industry roundup\n\nVenues are booked solid.',
    })
  })

  it('stores what it can when one attached email cannot be downloaded, then asks Resend to retry', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList.mockResolvedValue({
      data: {
        object: 'list',
        has_more: false,
        data: [
          { filename: 'a.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a1' },
          { filename: 'b.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a2' },
        ],
      },
    })
    fetchSpy.mockImplementation(async (url: string) =>
      url.endsWith('/a1')
        ? new Response('gone', { status: 404 })
        : new Response('From: x@example.com\r\nSubject: Second\r\n\r\nStill here.'),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'Fwd'))
    expect(res.status).toBe(500)
    expect(mockInsertValues).toHaveBeenCalledTimes(1)
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('Second\n\nStill here.')
  })

  it('on the retry, skips what was stored and stores the rest', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList.mockResolvedValue({
      data: {
        object: 'list',
        has_more: false,
        data: [
          { filename: 'a.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a1' },
          { filename: 'b.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a2' },
        ],
      },
    })
    fetchSpy.mockImplementation(async (url: string) =>
      new Response(`From: x@example.com\r\nSubject: ${url.endsWith('/a1') ? 'First' : 'Second'}\r\n\r\nBody.`),
    )
    // The second message was stored on the first delivery.
    mockFindFirst.mockImplementation(async (query: unknown) =>
      JSON.stringify(query).includes(sha('Second\n\nBody.')) ? { id: 'stored-before' } : undefined,
    )

    const res = await POST(webhookRequest('pat@example.com', 'Fwd'))
    const data = await res.json()
    expect(res.status).toBe(200)
    expect(mockInsertValues).toHaveBeenCalledTimes(1)
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('First\n\nBody.')
    expect(data.inputs).toEqual([
      { id: 'new-input-id', status: 'unprocessed' },
      { status: 'duplicate', existingId: 'stored-before' },
    ])
  })

  it('skips an attached email it cannot parse without failing the rest', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList.mockResolvedValue({
      data: {
        object: 'list',
        has_more: false,
        data: [
          { filename: 'big.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/big', size: 50 * 1024 * 1024 },
          { filename: 'ok.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/ok' },
        ],
      },
    })
    fetchSpy.mockImplementation(async () => new Response('From: x@example.com\r\nSubject: Fine\r\n\r\nRead me.'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'Fwd'))
    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalledTimes(1) // the oversized one is never downloaded
    expect(mockInsertValues).toHaveBeenCalledTimes(1)
  })

  it('reads every page of attachments, 100 at a time, and stops at 50 emails', async () => {
    const page = (start: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: `att_${start + i}`,
        filename: `m${start + i}.eml`,
        content_type: 'message/rfc822',
        download_url: `https://cdn.example/m${start + i}`,
      }))
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList
      .mockResolvedValueOnce({ data: { object: 'list', has_more: true, data: page(0, 30) } })
      .mockResolvedValueOnce({ data: { object: 'list', has_more: false, data: page(30, 30) } })
    fetchSpy.mockImplementation(async (url: string) =>
      new Response(`From: x@example.com\r\nSubject: ${url}\r\n\r\nBody.`),
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'Fwd'))
    expect(res.status).toBe(200)
    expect(mockAttachmentsList).toHaveBeenCalledTimes(2)
    expect(mockAttachmentsList.mock.calls[0][0]).toEqual({ emailId: EMAIL_ID, limit: 100 })
    expect(mockAttachmentsList.mock.calls[1][0]).toEqual({ emailId: EMAIL_ID, limit: 100, after: 'att_29' })
    expect(fetchSpy).toHaveBeenCalledTimes(50)
    expect(mockInsertValues).toHaveBeenCalledTimes(50)
  })

  it('asks Resend to retry an empty email whose attachments cannot be listed', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList.mockResolvedValue({ data: null, error: { name: 'rate_limit_exceeded', message: 'Too many requests' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'LinkedIn'))
    expect(res.status).toBe(500)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('still stores an email with a body of its own when its attachments cannot be listed', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'The export is broken.' } })
    mockAttachmentsList.mockRejectedValue(new Error('network down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@customer.example', 'Bug'))
    expect(res.status).toBe(200)
    expect(mockInsertValues).toHaveBeenCalledTimes(1)
  })

  it('treats a unique-key clash on insert as a duplicate, not an error', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'Same message.' } })
    mockInsertValues.mockImplementationOnce(() => {
      throw Object.assign(new Error('insert failed'), {
        cause: Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }),
      })
    })
    mockFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: 'winner' })

    const res = await POST(webhookRequest('pat@customer.example', 'Bug'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'duplicate', existingId: 'winner' })
    expect(mockStructureInput).not.toHaveBeenCalled()
  })

  it('does not treat a LinkedIn employee writing in person as a LinkedIn notification', async () => {
    mockReceivingGet.mockResolvedValue({
      data: { text: 'Loved the demo.\n\nUnsubscribe me from nothing, I just wanted to say hi.' },
    })
    await POST(webhookRequest('Sam Lee <slee@linkedin.com>', 'Following up'))
    expect(mockInsertValues.mock.calls[0][0]).toMatchObject({
      source: 'email',
      contributor: 'Sam Lee <slee@linkedin.com>',
      rawContent: 'Following up\n\nLoved the demo.\n\nUnsubscribe me from nothing, I just wanted to say hi.',
    })
  })

  it('stores an HTML-only email as text, not markup', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '', html: '<html><head><style>p{}</style></head><body><p>The export</p><p>is broken.</p></body></html>' } })
    await POST(webhookRequest('pat@customer.example', 'Bug'))
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('Bug\n\nThe export\nis broken.')
  })
})

describe('POST /api/webhooks/resend email id', () => {
  it("fetches the body and lists attachments by Resend's email_id, never the Message-ID header", async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'The export button is broken.' } })

    const res = await POST(webhookRequest('pat@example.com', 'Export bug'))
    expect(res.status).toBe(200)
    expect(mockReceivingGet).toHaveBeenCalledWith(EMAIL_ID)
    expect(mockAttachmentsList).toHaveBeenCalledWith({ emailId: EMAIL_ID, limit: 100 })
    expect(JSON.stringify([mockReceivingGet.mock.calls, mockAttachmentsList.mock.calls])).not.toContain(MESSAGE_ID)
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('Export bug\n\nThe export button is broken.')
  })

  it('stores a bulk forward with only attached emails once the email_id is read', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: '' } })
    mockAttachmentsList.mockResolvedValue({
      data: {
        object: 'list',
        has_more: false,
        data: [{ filename: 'a.eml', content_type: 'message/rfc822', download_url: 'https://cdn.example/a1' }],
      },
    })
    fetchSpy.mockImplementation(async () => new Response('From: x@example.com\r\nSubject: Inside\r\n\r\nForwarded body.'))

    const res = await POST(webhookRequest('pat@example.com', 'Fwd: bundle'))
    expect(res.status).toBe(200)
    expect(mockAttachmentsList).toHaveBeenCalledWith({ emailId: EMAIL_ID, limit: 100 })
    expect(mockInsertValues).toHaveBeenCalledTimes(1)
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('Inside\n\nForwarded body.')
  })

  it("logs Resend's error when the body can't be fetched, instead of dropping it silently", async () => {
    // The SDK returns API errors in the result rather than throwing
    mockReceivingGet.mockResolvedValue({ data: null, error: { name: 'not_found', message: 'Email not found' } })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'Subject only'))
    expect(res.status).toBe(200)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('not_found: Email not found'))
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('Subject only')
  })

  it('still reads an older payload that names the id `id`', async () => {
    mockReceivingGet.mockResolvedValue({ data: { text: 'Body.' } })

    const res = await POST(webhookRequest('pat@example.com', 'Old shape', { email_id: undefined, id: EMAIL_ID }))
    expect(res.status).toBe(200)
    expect(mockReceivingGet).toHaveBeenCalledWith(EMAIL_ID)
  })

  it('stores the subject without calling Resend when the event carries no email id', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await POST(webhookRequest('pat@example.com', 'No id', { email_id: undefined }))
    expect(res.status).toBe(200)
    expect(mockReceivingGet).not.toHaveBeenCalled()
    expect(mockAttachmentsList).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('no email_id'), MESSAGE_ID)
    expect(mockInsertValues.mock.calls[0][0].rawContent).toBe('No id')
  })
})
