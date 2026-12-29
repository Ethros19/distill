import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
/** The week of 5 October was run twice */
const found = [
  { id: 'signal-0', statement: 'Price comes up', synthesisId: 'first', periodEnd: new Date('2026-10-12T07:00:00Z') },
  { id: 'signal-1', statement: 'Customers ask about price', synthesisId: 'again', periodEnd: new Date('2026-10-12T15:00:00Z') },
]
const { generateText, loadMarket } = vi.hoisted(() => ({ generateText: vi.fn(), loadMarket: vi.fn() }))

vi.mock('drizzle-orm', () => ({ and: vi.fn(), gte: vi.fn(), lt: vi.fn(), eq: (_: unknown, key: string) => [key], inArray: (_: unknown, keys: string[]) => keys, like: vi.fn() }))
vi.mock('@/lib/schema', () => ({ settings: { key: 'key', value: 'value' }, signals: {}, syntheses: {} }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (keys: string[]) => keys.flatMap((key) => (store.has(key) ? [{ key, value: store.get(key) }] : [])),
        innerJoin: () => ({ where: async () => found }),
      }),
    }),
    insert: () => ({ values: (v: { key: string; value: string }) => ({ onConflictDoUpdate: async () => { store.set(v.key, v.value) } }) }),
  },
}))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/synthesis', () => ({ loadMarket }))

import { finishedWeeks, isQuarter, previousQuarter, quarterOf, weekId, weeksOf } from '@/lib/quarter'
import { getReport, loadSignals, nextTrendWork, parseReport, parseWeek, runTrends, stepReport, type WeekNotes } from '@/lib/trends'

const JAN_4 = new Date('2027-01-04T08:00:00Z')
const weekAnswer = JSON.stringify({ developments: [{ subject: 'Prices', text: 'Prices rose.', inputs: ['n1', 'made-up'] }] })
const trend = (evidence: string[], signals: string[] = []) => ({ title: 'Prices rise', direction: 'growing', what: 'Up.', why: 'Costs.', action: '', evidence, signals })
const answer = (...trends: unknown[]) => JSON.stringify({ bottom_line: 'Prices rose.', trends, watch: [{ text: 'Rents', evidence: ['2026-10-05#1'] }, { text: 'Nothing behind it', evidence: [] }] })
const goodReport = answer(trend(['2026-11-02#1', '2026-10-05#1', '2026-12-28#1'], ['S1', 'S9']))

beforeEach(() => {
  store.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  loadMarket.mockReset().mockResolvedValue([{ id: 'n1', source: 'rss', summary: 'Prices rose', type: 'observation', themes: [], urgency: 1 }])
  generateText.mockReset().mockImplementation(async ({ quality }: { quality: string }) => (quality === 'deep' ? goodReport : weekAnswer))
})

describe('quarters', () => {
  it('are made of whole weeks, each in the quarter of its Monday', () => {
    expect(weeksOf('2026-Q4').map(weekId)).toEqual(expect.arrayContaining(['2026-10-05', '2026-12-28']))
    expect(weeksOf('2026-Q4')).toHaveLength(13)
    expect(quarterOf(new Date('2027-01-03T23:00:00Z'))).toBe('2026-Q4')
    expect(quarterOf(JAN_4)).toBe('2027-Q1')
  })

  it('leave no week out or in twice', () => {
    let quarter = '2030-Q1'
    let next = weeksOf(quarter)[0].getTime()
    for (let i = 0; i < 24; i++) {
      const before = previousQuarter(quarter)
      const weeks = weeksOf(before)
      expect(weeks[weeks.length - 1].getTime()).toBe(next - 7 * 86_400_000)
      next = weeks[0].getTime()
      quarter = before
    }
    expect(quarter).toBe('2024-Q1')
  })

  it('count only weeks that are over, and are checked when they come from outside', () => {
    expect(finishedWeeks('2026-Q4', new Date('2026-12-29'))).toHaveLength(12)
    expect(['2026-Q4', '2026-Q5', "x'", null].map(isQuarter)).toEqual([true, false, false, false])
  })
})

describe('what the AI answers', () => {
  const notes = ['2026-10-05', '2026-10-12', '2026-10-19'].map((week): WeekNotes => ({ week, read: 1, developments: [{ subject: 's', text: week, inputs: ['n1'] }] }))

  it('keeps only inputs it was given', () => {
    expect(parseWeek(weekAnswer, '2026-10-05', [{ id: 'n1' }] as never).developments[0].inputs).toEqual(['n1'])
    expect(() => parseWeek(weekAnswer, '2026-10-05', [{ id: 'other' }] as never)).toThrow(/traced/)
  })

  it('drops a trend that was not seen in three different weeks', () => {
    const real = trend(['2026-10-19#1', '2026-10-05#1', '2026-10-12#1'])
    const thin = trend(['2026-10-05#1', '2026-10-12#1', '2026-10-12#1', '2026-11-30#1'])
    const { trends, watch } = parseReport(answer(real, thin), notes, [])
    expect(trends).toHaveLength(1)
    expect(trends[0].evidence.map((e) => e.week)).toEqual(['2026-10-05', '2026-10-12', '2026-10-19'])
    expect(watch.map((w) => w.text)).toEqual(['Rents'])
    expect(() => parseReport(answer(thin), notes, [])).toThrow(/No trend/)
  })
})

describe('writing a report', () => {
  it('counts a week that was run twice once', async () => {
    expect(await loadSignals(weeksOf('2026-Q4'))).toEqual([{ id: 'signal-1', statement: 'Customers ask about price', week: '2026-10-05' }])
  })

  it('notes each week once, then writes when the quarter is over', async () => {
    expect(await runTrends(JAN_4)).toEqual({ status: 'written', quarter: '2026-Q4' })
    expect(generateText).toHaveBeenCalledTimes(14)
    const report = await getReport('2026-Q4')
    expect(report).toMatchObject({ read: 13, trends: [{ signals: ['signal-1'] }] })
    expect(await nextTrendWork(JAN_4)).toBeNull()
    expect(await runTrends(JAN_4)).toBeNull()
    expect(generateText).toHaveBeenCalledTimes(14)
  })

  it('goes on where it stopped when a week fails', async () => {
    generateText.mockRejectedValueOnce(new Error('overloaded'))
    expect(await stepReport('2026-Q4', JAN_4)).toEqual({ status: 'reading', ready: 3, total: 13 })
    expect(await stepReport('2026-Q4', JAN_4)).toEqual({ status: 'reading', ready: 7, total: 13 })
  })

  it('writes a preview again once the quarter is complete', async () => {
    generateText.mockImplementation(async ({ quality }: { quality: string }) => (quality === 'deep' ? answer(trend(['2026-10-05#1', '2026-10-12#1', '2026-10-19#1'])) : weekAnswer))
    const early = new Date('2026-12-29')
    let step = await stepReport('2026-Q4', early)
    while (step.status === 'reading') step = await stepReport('2026-Q4', early)
    expect((await getReport('2026-Q4'))?.weeks).toHaveLength(12)
    expect(await nextTrendWork(early)).toBeNull()
    expect(await nextTrendWork(JAN_4)).toBe('2026-Q4')
  })

  it('does not keep trying long after the quarter, or before three weeks have passed', async () => {
    expect(await nextTrendWork(new Date('2027-01-20'))).toBe('2027-Q1')
    expect(await runTrends(new Date('2027-01-20'))).toEqual({ status: 'too-early', weeks: 2 })
    expect(generateText).not.toHaveBeenCalled()
  })

  it('writes nothing, and asks the AI nothing, when no news came in', async () => {
    loadMarket.mockResolvedValue([])
    expect(await runTrends(JAN_4)).toEqual({ status: 'too-early', weeks: 0 })
    expect(generateText).not.toHaveBeenCalled()
  })
})
