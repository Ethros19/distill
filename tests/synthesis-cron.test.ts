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
vi.mock('@/lib/weekly-email', () => ({ buildLetters: (...args: unknown[]) => mockBuildLetters(...args) }))

const mockPrepareNewsletter = vi.fn()
vi.mock('@/lib/newsletter', () => ({ prepareNewsletter: (...args: unknown[]) => mockPrepareNewsletter(...args) }))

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
    const run = { id: 'test-uuid', overview: null as unknown }
    const letters = { signals: { subject: 'S', html: 's' }, newsletter: null }

    beforeEach(() => {
      mockRunSynthesis.mockResolvedValue({ status: 'completed', synthesisId: 'test-uuid', signalCount: 3, inputCount: 10 })
      mockDbSelectWhere.mockResolvedValue([run])
      mockBuildLetters.mockResolvedValue(letters)
      mockSendDigestEmail.mockResolvedValue({ sent: true, recipients: ['a@b.com'] })
    })

    it('sends the emails for this run and reports who got them', async () => {
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        status: 'completed',
        synthesisId: 'test-uuid',
        inputCount: 10,
        signalCount: 3,
        digestSent: true,
        recipients: ['a@b.com'],
        newsletter: 'none',
      })
      expect(mockBuildLetters).toHaveBeenCalledWith(run, 'http://localhost')
      expect(mockSendDigestEmail).toHaveBeenCalledExactlyOnceWith({ signals: letters.signals, origin: 'http://localhost' })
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
      expect(await response.json()).toMatchObject({ digestSent: true, newsletter: 'failed', digestError: 'no access' })
    })

    it('reports a newsletter that could not be written, and still sends Signals', async () => {
      mockDbSelectWhere.mockResolvedValue([{ ...run, overview: { newsletter: null } }])
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ digestSent: true, digestError: expect.stringContaining('newsletter') })
    })

    it('returns 500 with the reason when the email fails, but keeps the synthesis', async () => {
      mockSendDigestEmail.mockResolvedValue({ sent: false, recipients: [], error: 'domain is not verified' })
      const response = await GET(makeRequest('Bearer test-secret'))
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ status: 'completed', digestSent: false, digestError: 'domain is not verified' })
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
