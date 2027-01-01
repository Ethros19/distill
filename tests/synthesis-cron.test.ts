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

const mockBuildLetters = vi.fn()
const design = vi.hoisted(() => ({ newsletter: { every: 1, start: '' } }))
vi.mock('@/lib/weekly-email', () => ({ getEmailDesign: async () => design, buildLetters: (...args: unknown[]) => mockBuildLetters(...args) }))

const mockPrepareNewsletter = vi.fn()
const mockWaitingLead = vi.fn()
const mockAskForArticle = vi.fn()
const mockMoveOldIssues = vi.fn()
vi.mock('@/lib/newsletter', () => ({ prepareNewsletter: (...args: unknown[]) => mockPrepareNewsletter(...args) }))
vi.mock('@/lib/articles', () => ({ waitingLead: () => mockWaitingLead(), passLead: async () => {} }))
vi.mock('@/lib/article-rounds', () => ({ askForArticle: (...args: unknown[]) => mockAskForArticle(...args) }))
vi.mock('@/lib/old-issues', () => ({ moveOldIssues: () => mockMoveOldIssues() }))

const mockSendSignals = vi.fn()
vi.mock('@/lib/send-signals', () => ({ sendWeeklySignals: (...args: unknown[]) => mockSendSignals(...args) }))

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
  syntheses: { id: Symbol('syntheses.id') },
}))

// Mock drizzle-orm operators
vi.mock('drizzle-orm', () => ({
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
    mockWaitingLead.mockResolvedValue(null)
    mockAskForArticle.mockResolvedValue({ status: 'waiting' })
    mockMoveOldIssues.mockResolvedValue(undefined)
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
      })
    })

    it('does not email Signals when skipped', async () => {
      mockRunSynthesis.mockResolvedValueOnce({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      await GET(makeRequest('Bearer test-secret'))
      expect(mockSendSignals).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // Complete flow tests
  // -------------------------------------------------------------------------

  describe('complete flow', () => {
    const run = { id: 'test-uuid', periodEnd: new Date('2027-01-11T07:00:00Z'), overview: null as unknown }
    const letters = { signals: { subject: 'S', html: 's' }, newsletter: null }

    beforeEach(() => {
      mockRunSynthesis.mockResolvedValue({ status: 'completed', synthesisId: 'test-uuid', signalCount: 3, inputCount: 10 })
      mockDbSelectWhere.mockResolvedValue([run])
      mockBuildLetters.mockResolvedValue(letters)
      mockSendSignals.mockResolvedValue({ sent: true, recipients: ['a@acme.example'] })
    })

    it('emails Signals to the team straight away', async () => {
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        status: 'completed',
        synthesisId: 'test-uuid',
        inputCount: 10,
        signalCount: 3,
        signalsSentTo: 1,
        newsletter: 'none',
      })
      expect(mockBuildLetters).toHaveBeenCalledWith(run, 'http://localhost')
      expect(mockSendSignals).toHaveBeenCalledExactlyOnceWith(letters.signals, 'http://localhost')
      expect(mockPrepareNewsletter).not.toHaveBeenCalled()
      // The run itself is never rewritten
      expect(mockDbUpdateSet).not.toHaveBeenCalled()
    })

    it('only drafts the newsletter, and reports a draft that failed', async () => {
      const newsletter = { subject: 'N', html: 'n' }
      mockBuildLetters.mockResolvedValue({ ...letters, newsletter })
      mockPrepareNewsletter.mockResolvedValueOnce({ status: 'ready' }).mockResolvedValueOnce({ status: 'failed', error: 'no access' })
      expect(await (await GET(makeRequest('Bearer test-secret'))).json()).toMatchObject({ newsletter: 'ready' })
      expect(mockPrepareNewsletter).toHaveBeenCalledWith(run, newsletter, 'http://localhost')
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ newsletter: 'failed', draftError: 'no access' })
    })

    it('asks for an article when newsletters start with one, and drafts nothing', async () => {
      const waiting = { ...run, overview: { newsletter: { format: 'topic' } } }
      mockDbSelectWhere.mockResolvedValue([waiting])
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ newsletter: 'waiting' })
      expect(mockAskForArticle).toHaveBeenCalledExactlyOnceWith(waiting, 'http://localhost')
      expect(mockPrepareNewsletter).not.toHaveBeenCalled()
      expect(mockSendSignals).toHaveBeenCalled()
    })

    it('asks to review the article that leads, and leaves the survey out', async () => {
      const newsletter = { subject: 'N', html: 'n' }
      mockBuildLetters.mockResolvedValue({ ...letters, newsletter })
      mockWaitingLead.mockResolvedValueOnce({ id: 'a' }).mockRejectedValueOnce(new Error('Resend is down'))
      mockPrepareNewsletter.mockResolvedValue({ status: 'ready' })
      expect(await (await GET(makeRequest('Bearer test-secret'))).json()).toMatchObject({ newsletter: 'waiting', signalsSentTo: 1 })
      expect(mockAskForArticle).toHaveBeenCalledExactlyOnceWith(run, 'http://localhost')
      expect(mockPrepareNewsletter).not.toHaveBeenCalled()
      // Not being able to tell stops neither the signals nor the survey
      vi.spyOn(console, 'error').mockImplementation(() => {})
      expect(await (await GET(makeRequest('Bearer test-secret'))).json()).toMatchObject({ newsletter: 'ready', signalsSentTo: 1 })
    })

    it('leaves an article that is ready for a week with a newsletter, and still sends Signals', async () => {
      design.newsletter = { every: 2, start: '2027-01-04' }
      mockWaitingLead.mockResolvedValue({ id: 'a' })
      try {
        const response = await GET(makeRequest('Bearer test-secret'))
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ newsletter: 'none', signalsSentTo: 1 })
        expect(mockAskForArticle).not.toHaveBeenCalled()
        expect(mockPrepareNewsletter).not.toHaveBeenCalled()
        mockDbSelectWhere.mockResolvedValue([{ ...run, periodEnd: new Date('2027-01-18T07:00:00Z') }])
        expect(await (await GET(makeRequest('Bearer test-secret'))).json()).toMatchObject({ newsletter: 'waiting' })
      } finally {
        design.newsletter = { every: 1, start: '' }
      }
    })

    it('gives older issues a place of their own before it writes anything', async () => {
      await GET(makeRequest('Bearer test-secret'))
      expect(mockMoveOldIssues.mock.invocationCallOrder[0]).toBeLessThan(mockRunSynthesis.mock.invocationCallOrder[0])
    })

    it('still drafts the newsletter when Signals fails, and reports it', async () => {
      mockBuildLetters.mockResolvedValue({ ...letters, newsletter: { subject: 'N', html: 'n' } })
      mockPrepareNewsletter.mockResolvedValueOnce({ status: 'ready' })
      mockSendSignals.mockResolvedValueOnce({ sent: false, recipients: [], error: 'network down' })
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ newsletter: 'ready', signalsError: 'network down' })
    })

    it('reports a newsletter that could not be written', async () => {
      mockDbSelectWhere.mockResolvedValue([{ ...run, overview: { newsletter: null } }])
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ draftError: expect.stringContaining('newsletter') })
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
