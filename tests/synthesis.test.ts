import { describe, it, expect, vi, beforeEach } from 'vitest'
import { calculatePeriod, loadSynthesisInputs } from '@/lib/synthesis'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

// Mock db module. `where` resolves to the next queued result (default: no rows)
// and also supports the `.orderBy().limit()` chain the industry queries use.
const { mockWhere, mockInsert, mockValues, mockReturning, mockUpdateSet, mockSynthesize, mockGenerateText, mockRefreshSignalImpact } = vi.hoisted(() => ({
  mockWhere: vi.fn((): unknown => []),
  mockInsert: vi.fn(),
  mockValues: vi.fn(),
  mockReturning: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockSynthesize: vi.fn(),
  mockGenerateText: vi.fn(),
  mockRefreshSignalImpact: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => {
          const result = Promise.resolve(mockWhere())
          return Object.assign(result, { orderBy: () => Object.assign(result, { limit: () => result }) })
        },
      }),
    }),
    insert: (table: unknown) => {
      mockInsert(table)
      return { values: (vals: unknown) => {
        mockValues(vals)
        return { returning: mockReturning }
      }}
    },
    update: () => ({
      set: (vals: unknown) => {
        mockUpdateSet(vals)
        return { where: () => Promise.resolve() }
      },
    }),
  },
}))

// Mock LLM provider factory
vi.mock('@/lib/llm/provider-factory', () => ({
  getLLMProviderAsync: async () => ({
    synthesize: mockSynthesize,
    generateText: mockGenerateText,
  }),
}))

// Account weighting runs after signals are inserted; it is covered by its own tests
vi.mock('@/lib/account-impact', () => ({
  refreshSignalImpact: mockRefreshSignalImpact,
}))

const { mockFormat, mockSuggestTopics } = vi.hoisted(() => ({ mockFormat: vi.fn(() => 'survey'), mockSuggestTopics: vi.fn(async (): Promise<unknown> => []) }))
const rhythm = vi.hoisted(() => ({ every: 1, start: '', series: [] as object[] }))
vi.mock('@/lib/series-store', () => ({ pastSeries: async () => ['money'] }))
vi.mock('@/lib/earlier-news', () => ({ earlierNews: async () => null }))
vi.mock('@/lib/weekly-email', () => ({ getEmailDesign: async () => ({ newsletter: { ...rhythm, format: mockFormat() } }) }))
const mockAllKept = vi.hoisted(() => vi.fn(async () => [{ issue: { topic: 'Waiting' } }]))
vi.mock('@/lib/kept-store', () => ({ allKept: mockAllKept }))
vi.mock('@/lib/topic-writer', () => ({ suggestTopics: mockSuggestTopics }))

const { mockMatchRelatedWork } = vi.hoisted(() => ({ mockMatchRelatedWork: vi.fn(async (): Promise<string[][]> => []) }))
vi.mock('@/lib/related-work', () => ({ matchRelatedWork: mockMatchRelatedWork }))
const { mockCheckDocuments } = vi.hoisted(() => ({ mockCheckDocuments: vi.fn(async (): Promise<unknown> => []) }))
vi.mock('@/lib/existing-work', () => ({ getDocuments: async () => [], checkDocuments: mockCheckDocuments }))

// Mock schema (pass through real tables as identifiers for mock tracking)
vi.mock('@/lib/schema', () => ({
  inputs: { source: 'source', createdAt: 'created_at', status: 'status', isFeedback: 'is_feedback', stream: 'stream', urgency: 'urgency' },
  syntheses: { id: 'id' },
  signals: { id: 'id', status: 'status', statement: 'statement', themes: 'themes', strength: 'strength', notes: 'notes' },
  settings: { key: 'key', value: 'value' },
}))

// Mock drizzle-orm operators (they just return their args for test assertions)
vi.mock('drizzle-orm', () => ({
  and: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
  gte: (...args: unknown[]) => args,
  lt: (...args: unknown[]) => args,
  ne: (...args: unknown[]) => args,
  or: (...args: unknown[]) => args,
  inArray: (...args: unknown[]) => args,
  isNotNull: (...args: unknown[]) => args,
  isNull: (...args: unknown[]) => ['isNull', ...args],
  notInArray: (...args: unknown[]) => ['notInArray', ...args],
  desc: (...args: unknown[]) => args,
}))

// ---------------------------------------------------------------------------
// calculatePeriod tests
// ---------------------------------------------------------------------------

describe('calculatePeriod', () => {
  it('returns 7-day window ending at provided now', () => {
    const now = new Date('2026-03-24T09:00:00Z')
    const { periodStart, periodEnd } = calculatePeriod(now)

    expect(periodEnd).toEqual(now)
    expect(periodStart).toEqual(new Date('2026-03-17T09:00:00Z'))
  })

  it('defaults to current time when no now provided', () => {
    const before = Date.now()
    const { periodStart, periodEnd } = calculatePeriod()
    const after = Date.now()

    expect(periodEnd.getTime()).toBeGreaterThanOrEqual(before)
    expect(periodEnd.getTime()).toBeLessThanOrEqual(after)

    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000
    const diff = periodEnd.getTime() - periodStart.getTime()
    expect(diff).toBe(sevenDaysMs)
  })

  it('handles month boundaries correctly', () => {
    const now = new Date('2026-04-03T09:00:00Z')
    const { periodStart, periodEnd } = calculatePeriod(now)

    expect(periodEnd).toEqual(now)
    expect(periodStart).toEqual(new Date('2026-03-27T09:00:00Z'))
  })
})

// ---------------------------------------------------------------------------
// runSynthesis tests
// ---------------------------------------------------------------------------

describe('loadSynthesisInputs', () => {
  it('reads everything, however busy a topic is', async () => {
    const row = (i: number) => ({ id: `n${i}`, source: 'rss', contributor: 'Feed', summary: 'News', stream: 'ai', rawContent: 'x' })
    mockWhere.mockReturnValueOnce([]).mockReturnValueOnce([]).mockReturnValueOnce(Array.from({ length: 300 }, (_, i) => row(i)))
    expect((await loadSynthesisInputs(new Date('2026-12-21'), new Date('2026-12-28')))?.market).toHaveLength(300)
  })
})

describe('runSynthesis', () => {
  // Import dynamically after mocks are set up
  let runSynthesis: typeof import('@/lib/synthesis').runSynthesis

  beforeEach(async () => {
    vi.clearAllMocks()

    // Re-import to pick up mocks
    const mod = await import('@/lib/synthesis')
    runSynthesis = mod.runSynthesis
  })

  // -------------------------------------------------------------------------
  // Zero-input guard
  // -------------------------------------------------------------------------

  describe('zero-input guard', () => {
    it('returns skipped when DB returns 0 inputs', async () => {
      mockWhere.mockResolvedValueOnce([])

      const result = await runSynthesis()

      expect(result).toEqual({
        status: 'skipped',
        reason: 'no inputs in period',
        inputCount: 0,
      })

      // No LLM call
      expect(mockSynthesize).not.toHaveBeenCalled()
      // No DB inserts
      expect(mockInsert).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------------
  // Successful synthesis
  // -------------------------------------------------------------------------

  describe('successful synthesis', () => {
    const mockInputRows = [
      {
        id: 'input-1',
        summary: 'Users want dark mode',
        type: 'feature_request',
        themes: ['ui', 'accessibility'],
        urgency: 3,
        source: 'email',
        status: 'processed',
        createdAt: new Date('2026-03-20T10:00:00Z'),
      },
      {
        id: 'input-2',
        summary: 'Login is slow',
        type: 'bug_report',
        themes: ['performance'],
        urgency: 4,
        source: 'paste',
        status: 'processed',
        createdAt: new Date('2026-03-21T10:00:00Z'),
      },
      {
        id: 'input-3',
        summary: 'Love the new dashboard',
        type: 'praise',
        themes: ['ui', 'dashboard'],
        urgency: 1,
        source: 'email',
        status: 'processed',
        createdAt: new Date('2026-03-22T10:00:00Z'),
      },
    ]

    const mockLLMSignals = [
      {
        statement: 'UI improvements are a top priority',
        reasoning: 'Multiple users mentioned UI-related feedback',
        evidence: ['input-1', 'input-3'],
        suggested_action: 'Prioritize dark mode and dashboard enhancements',
        themes: ['ui', 'accessibility', 'dashboard'],
        strength: 2,
      },
      {
        statement: 'Performance issues need attention',
        reasoning: 'Login slowness reported with high urgency',
        evidence: ['input-2'],
        suggested_action: 'Investigate login performance bottlenecks',
        themes: ['performance'],
        strength: 1,
      },
    ]

    const mockSynthesisRecord = {
      id: 'synthesis-uuid-1',
      createdAt: new Date(),
      periodStart: new Date('2026-03-17T09:00:00Z'),
      periodEnd: new Date('2026-03-24T09:00:00Z'),
      inputCount: 3,
      signalCount: 2,
      digestMarkdown: null,
      trigger: 'cron',
    }

    beforeEach(() => {
      mockWhere.mockResolvedValueOnce(mockInputRows)
      mockSynthesize.mockResolvedValueOnce(mockLLMSignals)
      mockReturning.mockResolvedValueOnce([mockSynthesisRecord])
    })

    it('returns completed with correct counts', async () => {
      const result = await runSynthesis({ trigger: 'cron' })

      expect(result).toEqual({
        status: 'completed',
        synthesisId: 'synthesis-uuid-1',
        signalCount: 2,
        inputCount: 3,
      })
    })

    it('calls LLM synthesize with mapped inputs', async () => {
      await runSynthesis({ trigger: 'cron' })

      expect(mockSynthesize).toHaveBeenCalledOnce()
      const [synthesisInputs] = mockSynthesize.mock.calls[0]

      expect(synthesisInputs).toHaveLength(3)
      expect(synthesisInputs[0]).toEqual({
        id: 'input-1',
        summary: 'Users want dark mode',
        type: 'feature_request',
        themes: ['ui', 'accessibility'],
        urgency: 3,
        source: 'email',
      })
    })

    describe('with market news', () => {
      const news = { id: 'news-1', summary: 'A rival launched', type: 'observation', themes: [], urgency: 2, source: 'rss', contributor: 'Trade News', rawContent: 'x', stream: null }
      const answer = {
        bottom_line: 'A rival moved.',
        items: [{ title: 'A rival launched', what: 'It did.', why: 'Input 1 asked for it.', action: '', market: ['news-1', 'made-up'] }],
      }
      // Streams, then the first group of news
      beforeEach(() => mockWhere.mockResolvedValueOnce([]).mockResolvedValueOnce([news]))

      it('keeps news out of the signals and saves the overview', async () => {
        mockGenerateText
          .mockResolvedValueOnce(JSON.stringify(answer))
          .mockResolvedValueOnce(JSON.stringify({ connections: [{ item: 1, why: 'Asked for on a call.', action: '', inside: ['input-1'] }] }))
        await runSynthesis()
        expect(mockSynthesize.mock.calls[0][0].map((i: { id: string }) => i.id)).not.toContain('news-1')
        const saved = mockValues.mock.calls[0][0]
        expect(saved.overview.items[0]).toMatchObject({ market: ['news-1'], inside: ['input-1'] })
        expect(saved.digestMarkdown).toContain('A rival launched')
      })

      it.each([true, false])('writes a newsletter and suggests topics only in a week with an issue (%s)', async (due) => {
        const letter = { headline: 'H', intro: 'I', items: [{ item: 1, title: 'T', what: 'W', why: 'Y' }], also: [] }
        mockGenerateText.mockResolvedValueOnce(JSON.stringify(answer)).mockResolvedValueOnce('{"connections": []}').mockResolvedValueOnce(JSON.stringify(letter))
        mockFormat.mockReturnValueOnce('topic')
        mockSuggestTopics.mockClear()
        const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
        Object.assign(rhythm, { series: [{ id: 'money' }, { id: 'news' }], every: 2, start: due ? new Date().toISOString().slice(0, 10) : nextWeek })
        try {
          await runSynthesis()
        } finally {
          Object.assign(rhythm, { every: 1, start: '', series: [] })
        }
        const { overview } = mockValues.mock.calls[0][0]
        expect(overview.items).toHaveLength(1)
        expect('newsletter' in overview).toBe(due)
        expect(mockSuggestTopics).toHaveBeenCalledTimes(due ? 1 : 0)
        // Not one that is written already
        if (due) expect(mockSuggestTopics).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ turnedDown: ['Waiting'], series: [{ id: 'news' }, { id: 'money' }] }))
      })

      it('keeps the signals when the overview fails', async () => {
        mockGenerateText.mockRejectedValueOnce(new Error('down'))
        expect(await runSynthesis()).toMatchObject({ status: 'completed', signalCount: 2 })
        expect(mockValues.mock.calls[0][0].overview).toBeNull()
      })
    })

    it('drops citations that match no input, and signals left with none', async () => {
      mockSynthesize.mockReset()
      mockSynthesize.mockResolvedValueOnce([
        { ...mockLLMSignals[0], evidence: ['input-1', 'made-up', 'input-1'], strength: 9 },
        { ...mockLLMSignals[1], evidence: ['made-up'] },
      ])
      await runSynthesis()
      const batch = mockValues.mock.calls[1][0]
      expect(batch).toHaveLength(1)
      expect(batch[0]).toMatchObject({ evidence: ['input-1'], strength: 1 })
      expect(mockValues.mock.calls[0][0].signalCount).toBe(1)
    })

    it('saves matched work apart from the evidence', async () => {
      mockReturning.mockResolvedValueOnce([{ id: 'sig-1' }, { id: 'sig-2' }])
      mockMatchRelatedWork.mockResolvedValueOnce([['work-1'], []])
      await runSynthesis()
      expect(mockUpdateSet).toHaveBeenCalledWith({ relatedWork: ['work-1'] })
      expect(mockValues.mock.calls[1][0][0].evidence).toEqual(['input-1', 'input-3'])
    })

    it('links documents already written, and changes only the next steps that use them', async () => {
      mockReturning.mockResolvedValueOnce([{ id: 'sig-1' }, { id: 'sig-2' }])
      mockMatchRelatedWork.mockResolvedValueOnce([['work-1'], ['work-2']])
      mockCheckDocuments.mockResolvedValueOnce([{ documents: ['doc-1'], action: 'Send the plan' }, { documents: [], action: 'x' }])
      await runSynthesis()
      expect(mockUpdateSet.mock.calls.map(([set]) => set)).toEqual([{ relatedWork: ['doc-1', 'work-1'], suggestedAction: 'Send the plan' }, { relatedWork: ['work-2'] }])
    })

    it('keeps Linear matches when checking documents fails', async () => {
      mockReturning.mockResolvedValueOnce([{ id: 'sig-1' }, { id: 'sig-2' }])
      mockMatchRelatedWork.mockResolvedValueOnce([['work-1'], []])
      mockCheckDocuments.mockRejectedValueOnce(new Error('down'))
      expect((await runSynthesis()).status).toBe('completed')
      expect(mockUpdateSet).toHaveBeenCalledWith({ relatedWork: ['work-1'] })
    })

    it('still completes when matching work fails', async () => {
      mockReturning.mockResolvedValueOnce([{ id: 'sig-1' }, { id: 'sig-2' }])
      mockMatchRelatedWork.mockRejectedValueOnce(new Error('down'))
      expect((await runSynthesis()).status).toBe('completed')
    })

    it('inserts synthesis record with trigger cron', async () => {
      await runSynthesis({ trigger: 'cron' })

      // First insert call is for the synthesis record
      const firstInsertValues = mockValues.mock.calls[0][0]
      expect(firstInsertValues.inputCount).toBe(3)
      expect(firstInsertValues.signalCount).toBe(2)
      expect(firstInsertValues.trigger).toBe('cron')
    })

    it('inserts correct signal records', async () => {
      await runSynthesis({ trigger: 'cron' })

      // One insert for the synthesis record, then one batch insert for all signals
      expect(mockValues).toHaveBeenCalledTimes(2)
      const signalBatch = mockValues.mock.calls[1][0]
      expect(signalBatch).toHaveLength(2)

      // Signal 1
      const signal1Values = signalBatch[0]
      expect(signal1Values.synthesisId).toBe('synthesis-uuid-1')
      expect(signal1Values.statement).toBe('UI improvements are a top priority')
      expect(signal1Values.reasoning).toBe('Multiple users mentioned UI-related feedback')
      expect(signal1Values.evidence).toEqual(['input-1', 'input-3'])
      expect(signal1Values.suggestedAction).toBe('Prioritize dark mode and dashboard enhancements')
      expect(signal1Values.themes).toEqual(['ui', 'accessibility', 'dashboard'])
      expect(signal1Values.strength).toBe(2)

      // Signal 2
      const signal2Values = signalBatch[1]
      expect(signal2Values.synthesisId).toBe('synthesis-uuid-1')
      expect(signal2Values.statement).toBe('Performance issues need attention')
      expect(signal2Values.evidence).toEqual(['input-2'])
      expect(signal2Values.strength).toBe(1)
    })
  })

  // -------------------------------------------------------------------------
  // DB write verification
  // -------------------------------------------------------------------------

  describe('database persistence', () => {
    const mockInputRows = [
      {
        id: 'input-a',
        summary: 'Feature A',
        type: 'feature_request',
        themes: ['billing'],
        urgency: 2,
        source: 'email',
        status: 'processed',
        createdAt: new Date('2026-03-20T10:00:00Z'),
      },
      {
        id: 'input-b',
        summary: 'Bug B',
        type: 'bug_report',
        themes: ['auth'],
        urgency: 5,
        source: 'paste',
        status: 'processed',
        createdAt: new Date('2026-03-21T10:00:00Z'),
      },
    ]

    const mockLLMSignals = [
      {
        statement: 'Auth reliability is critical',
        reasoning: 'High urgency auth bug reported',
        evidence: ['input-b'],
        suggested_action: 'Audit auth flow',
        themes: ['auth', 'reliability'],
        strength: 1,
      },
    ]

    const mockSynthesisRecord = {
      id: 'synthesis-uuid-2',
      createdAt: new Date(),
      periodStart: new Date('2026-03-17T09:00:00Z'),
      periodEnd: new Date('2026-03-24T09:00:00Z'),
      inputCount: 2,
      signalCount: 1,
      digestMarkdown: null,
      trigger: 'cron',
    }

    beforeEach(() => {
      mockWhere.mockResolvedValueOnce(mockInputRows)
      mockSynthesize.mockResolvedValueOnce(mockLLMSignals)
      mockReturning.mockResolvedValueOnce([mockSynthesisRecord])
    })

    it('synthesis record contains correct period and counts', async () => {
      const now = new Date('2026-03-24T09:00:00Z')
      await runSynthesis({ trigger: 'cron', now })

      const synthesisValues = mockValues.mock.calls[0][0]
      expect(synthesisValues.periodStart).toEqual(new Date('2026-03-17T09:00:00Z'))
      expect(synthesisValues.periodEnd).toEqual(new Date('2026-03-24T09:00:00Z'))
      expect(synthesisValues.inputCount).toBe(2)
      expect(synthesisValues.signalCount).toBe(1)
      expect(synthesisValues.trigger).toBe('cron')
    })

    it('signal record maps suggested_action to suggestedAction', async () => {
      await runSynthesis({ trigger: 'cron' })

      const [signalValues] = mockValues.mock.calls[1][0]
      expect(signalValues.suggestedAction).toBe('Audit auth flow')
      expect(signalValues.themes).toEqual(['auth', 'reliability'])
    })

    it('signal evidence is stored as array of input IDs', async () => {
      await runSynthesis({ trigger: 'cron' })

      const [signalValues] = mockValues.mock.calls[1][0]
      expect(Array.isArray(signalValues.evidence)).toBe(true)
      expect(signalValues.evidence).toEqual(['input-b'])
    })

    it('signal themes is stored as array of strings', async () => {
      await runSynthesis({ trigger: 'cron' })

      const [signalValues] = mockValues.mock.calls[1][0]
      expect(Array.isArray(signalValues.themes)).toBe(true)
      expect(signalValues.themes).toEqual(['auth', 'reliability'])
    })

    it('supports manual trigger type', async () => {
      await runSynthesis({ trigger: 'manual' })

      const synthesisValues = mockValues.mock.calls[0][0]
      expect(synthesisValues.trigger).toBe('manual')
    })

    it('defaults trigger to cron when not specified', async () => {
      await runSynthesis()

      const synthesisValues = mockValues.mock.calls[0][0]
      expect(synthesisValues.trigger).toBe('cron')
    })
  })
})
