import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Mock runSynthesis
const mockRunSynthesis = vi.fn()
vi.mock('@/lib/synthesis', () => ({
  runSynthesis: (...args: unknown[]) => mockRunSynthesis(...args),
}))

// Mock digest module
const mockRenderDigest = vi.fn()
const mockDigestToHtml = vi.fn()
vi.mock('@/lib/digest', () => ({
  renderDigest: (...args: unknown[]) => mockRenderDigest(...args),
  renderNewsletter: (newsletter: unknown, _s: unknown, _e: unknown, links: Map<string, unknown>) => JSON.stringify([newsletter, [...links]]),
  digestToHtml: (...args: unknown[]) => mockDigestToHtml(...args),
}))

vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))

// Mock email module
const mockSendDigestEmail = vi.fn()
vi.mock('@/lib/email', () => ({
  sendDigestEmail: (...args: unknown[]) => mockSendDigestEmail(...args),
}))

// Mock feed poller (the route polls feeds before synthesizing)
const mockPollAllDueFeeds = vi.fn()
vi.mock('@/lib/feed-poller', () => ({
  pollAllDueFeeds: (...args: unknown[]) => mockPollAllDueFeeds(...args),
}))

// Mock db module
const mockDbSelectWhere = vi.fn()
const mockDbUpdateSet = vi.fn()
const mockDbUpdateWhere = vi.fn()

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: mockDbSelectWhere,
      }),
    }),
    update: () => ({
      set: (vals: unknown) => {
        mockDbUpdateSet(vals)
        return { where: mockDbUpdateWhere }
      },
    }),
  },
}))

// Mock schema
vi.mock('@/lib/schema', () => ({
  inputs: { id: Symbol('inputs.id') },
  signals: { synthesisId: Symbol('signals.synthesisId') },
  syntheses: { id: Symbol('syntheses.id') },
}))

// Mock drizzle-orm operators
vi.mock('drizzle-orm', () => ({
  inArray: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers()
  if (authHeader) {
    headers.set('authorization', authHeader)
  }
  return new NextRequest('http://localhost/api/cron/synthesis', { headers })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Synthesis cron route', () => {
  let GET: typeof import('@/app/api/cron/synthesis/route').GET

  beforeEach(async () => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'test-secret'
    mockPollAllDueFeeds.mockResolvedValue({ newItems: 0, feedsPolled: 0 })

    const mod = await import('@/app/api/cron/synthesis/route')
    GET = mod.GET
  })

  // -------------------------------------------------------------------------
  // Auth tests
  // -------------------------------------------------------------------------

  describe('authentication', () => {
    it('returns 401 when no Authorization header', async () => {
      const response = await GET(makeRequest())
      expect(response.status).toBe(401)

      const body = await response.json()
      expect(body).toEqual({ error: 'Unauthorized' })
    })

    it('returns 401 when wrong bearer token', async () => {
      const response = await GET(makeRequest('Bearer wrong-token'))
      expect(response.status).toBe(401)

      const body = await response.json()
      expect(body).toEqual({ error: 'Unauthorized' })
    })

    it('proceeds with valid auth', async () => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)

      const body = await response.json()
      expect(body.status).toBe('skipped')
    })

    it('polls due feeds before running synthesis', async () => {
      const order: string[] = []
      mockPollAllDueFeeds.mockImplementationOnce(async () => {
        order.push('poll')
        return { newItems: 3, feedsPolled: 2 }
      })
      mockRunSynthesis.mockImplementationOnce(async () => {
        order.push('synthesize')
        return { status: 'skipped', reason: 'no inputs in period', inputCount: 0 }
      })

      await GET(makeRequest('Bearer test-secret'))

      expect(order).toEqual(['poll', 'synthesize'])
    })

    it('does not poll feeds when unauthorized', async () => {
      await GET(makeRequest('Bearer wrong-token'))

      expect(mockPollAllDueFeeds).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // Skip flow tests
  // -------------------------------------------------------------------------

  describe('skip flow (zero-input guard)', () => {
    it('returns skip response when no inputs in period', async () => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)

      const body = await response.json()
      expect(body).toEqual({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
        signalCount: 0,
        digestSent: false,
      })
    })

    it('does not call renderDigest when skipped', async () => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      await GET(makeRequest('Bearer test-secret'))
      expect(mockRenderDigest).not.toHaveBeenCalled()
    })

    it('does not call sendDigestEmail when skipped', async () => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      await GET(makeRequest('Bearer test-secret'))
      expect(mockSendDigestEmail).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // Complete flow tests
  // -------------------------------------------------------------------------

  describe('complete flow', () => {
    const mockSignalRows = [
      {
        id: 'signal-1',
        synthesisId: 'test-uuid',
        statement: 'Users want dark mode',
        reasoning: 'Multiple users requested it',
        evidence: ['input-1', 'input-2'],
        suggestedAction: 'Add dark mode toggle',
        themes: ['ui', 'accessibility'],
        strength: 2,
      },
      {
        id: 'signal-2',
        synthesisId: 'test-uuid',
        statement: 'Login is slow',
        reasoning: 'Reported with high urgency',
        evidence: ['input-3'],
        suggestedAction: 'Optimize auth flow',
        themes: ['performance'],
        strength: 1,
      },
      {
        id: 'signal-3',
        synthesisId: 'test-uuid',
        statement: 'Billing UX confusing',
        reasoning: 'Multiple complaints',
        evidence: ['input-4', 'input-5'],
        suggestedAction: 'Redesign billing page',
        themes: ['billing', 'ux'],
        strength: 2,
      },
    ]

    const mockSynthesisRecord = {
      id: 'test-uuid',
      createdAt: new Date('2026-03-24T09:00:00Z'),
      periodStart: new Date('2026-03-17T09:00:00Z'),
      periodEnd: new Date('2026-03-24T09:00:00Z'),
      inputCount: 10,
      signalCount: 3,
      digestMarkdown: null,
      trigger: 'cron',
    }

    beforeEach(() => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'completed',
        synthesisId: 'test-uuid',
        signalCount: 3,
        inputCount: 10,
      })

      // First db.select().from().where() call returns signal rows
      // Second db.select().from().where() call returns synthesis record
      mockDbSelectWhere
        .mockResolvedValueOnce(mockSignalRows)
        .mockResolvedValueOnce([mockSynthesisRecord])

      mockRenderDigest.mockReturnValueOnce('# Digest Markdown')
      mockDigestToHtml.mockReturnValueOnce('<h1>Digest HTML</h1>')
      mockDbUpdateWhere.mockResolvedValueOnce(undefined)
      mockSendDigestEmail.mockResolvedValueOnce({
        sent: true,
        recipients: ['a@b.com'],
      })
    })

    it('returns completed response with correct fields', async () => {
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)

      const body = await response.json()
      expect(body).toEqual({
        status: 'completed',
        synthesisId: 'test-uuid',
        inputCount: 10,
        signalCount: 3,
        digestSent: true,
        recipients: ['a@b.com'],
      })
    })

    it('calls renderDigest with mapped signal data', async () => {
      await GET(makeRequest('Bearer test-secret'))

      expect(mockRenderDigest).toHaveBeenCalledOnce()
      const [signals, periodStart, periodEnd, inputCount] = mockRenderDigest.mock.calls[0]

      expect(signals).toHaveLength(3)
      expect(signals[0]).toEqual({
        statement: 'Users want dark mode',
        reasoning: 'Multiple users requested it',
        evidence: ['input-1', 'input-2'],
        suggested_action: 'Add dark mode toggle',
        themes: ['ui', 'accessibility'],
        strength: 2,
        related_work: [],
      })

      expect(periodStart).toEqual(new Date('2026-03-17T09:00:00Z'))
      expect(periodEnd).toEqual(new Date('2026-03-24T09:00:00Z'))
      expect(inputCount).toBe(10)
    })

    it('calls digestToHtml with rendered markdown', async () => {
      await GET(makeRequest('Bearer test-secret'))

      expect(mockDigestToHtml).toHaveBeenCalledOnce()
      expect(mockDigestToHtml).toHaveBeenCalledWith('# Digest Markdown')
    })

    it('does not overwrite the AI narrative stored in digestMarkdown', async () => {
      await GET(makeRequest('Bearer test-secret'))

      // runSynthesis stores the narrative; the email digest must not replace it
      expect(mockDbUpdateSet).not.toHaveBeenCalled()
    })

    it('calls sendDigestEmail with the rendered html', async () => {
      await GET(makeRequest('Bearer test-secret'))

      expect(mockSendDigestEmail).toHaveBeenCalledOnce()
      const [options] = mockSendDigestEmail.mock.calls[0]
      expect(options.signals.html).toBe('<h1>Digest HTML</h1>')
      expect(options.signals.subject).toContain('3 signals')
      expect(options.newsletter).toBeNull()
      expect(options.periodStart).toEqual(new Date('2026-03-17T09:00:00Z'))
      expect(options.periodEnd).toEqual(new Date('2026-03-24T09:00:00Z'))
    })

    const newsletter = { headline: 'H', intro: 'I', items: [{ title: 'T', what: 'W', why: 'Y', market: ['m1', 'm2'] }], also: [] }
    const withOverview = (overview: unknown) =>
      mockDbSelectWhere.mockReset().mockResolvedValueOnce(mockSignalRows).mockResolvedValueOnce([{ ...mockSynthesisRecord, overview }])

    it('sends the newsletter under the company name, linking only published pages', async () => {
      withOverview({ newsletter }).mockResolvedValueOnce([
        { id: 'm1', source: 'rss', feedUrl: 'https://www.news.example/a' },
        { id: 'm2', source: 'email', feedUrl: 'https://private.example' },
      ])
      mockDigestToHtml.mockImplementationOnce((md: string) => md)
      await GET(makeRequest('Bearer test-secret'))
      const [options] = mockSendDigestEmail.mock.calls[0]
      expect(options.newsletter).toMatchObject({ subject: 'H', fromName: 'Acme' })
      expect(options.newsletter.html).toContain('news.example')
      expect(options.newsletter.html).not.toContain('private.example')
    })

    it('reports a newsletter that could not be written, and still sends Signals', async () => {
      withOverview({ newsletter: null })
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ digestSent: true, digestError: expect.stringContaining('newsletter') })
    })
  })

  // -------------------------------------------------------------------------
  // Email failure graceful degradation
  // -------------------------------------------------------------------------

  describe('email failure', () => {
    beforeEach(() => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'completed',
        synthesisId: 'test-uuid',
        signalCount: 2,
        inputCount: 5,
      })

      mockDbSelectWhere
        .mockResolvedValueOnce([{
          id: 'signal-1',
          synthesisId: 'test-uuid',
          statement: 'Test signal',
          reasoning: 'Test reason',
          evidence: ['input-1'],
          suggestedAction: 'Test action',
          themes: ['test'],
          strength: 1,
        }])
        .mockResolvedValueOnce([{
          id: 'test-uuid',
          createdAt: new Date(),
          periodStart: new Date('2026-03-17T09:00:00Z'),
          periodEnd: new Date('2026-03-24T09:00:00Z'),
          inputCount: 5,
          signalCount: 2,
          digestMarkdown: null,
          trigger: 'cron',
        }])

      mockRenderDigest.mockReturnValueOnce('# Digest')
      mockDigestToHtml.mockReturnValueOnce('<h1>Digest</h1>')
      mockDbUpdateWhere.mockResolvedValueOnce(undefined)

      mockSendDigestEmail.mockResolvedValueOnce({
        sent: false,
        recipients: ['a@b.com'],
        error: 'domain is not verified',
      })
    })

    it('returns 500 with the reason when the email fails, but keeps the synthesis', async () => {
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)

      const body = await response.json()
      expect(body.status).toBe('completed')
      expect(body.digestError).toBe('domain is not verified')
      expect(body.digestSent).toBe(false)
    })
  })

  // -------------------------------------------------------------------------
  // LLM error handling
  // -------------------------------------------------------------------------

  describe('error handling', () => {
    it('returns 500 with error status when runSynthesis throws', async () => {
      mockRunSynthesis.mockRejectedValueOnce(new Error('LLM rate limit exceeded'))

      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)

      const body = await response.json()
      expect(body).toEqual({
        status: 'error',
        error: 'LLM rate limit exceeded',
      })
    })

    it('handles non-Error throws gracefully', async () => {
      mockRunSynthesis.mockRejectedValueOnce('string error')

      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)

      const body = await response.json()
      expect(body).toEqual({
        status: 'error',
        error: 'Unknown error',
      })
    })
  })
})
