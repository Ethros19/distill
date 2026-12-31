import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rows } = vi.hoisted(() => ({ rows: { queue: [] as unknown[][] } }))
/** Every query answers with the next queued result, whatever is chained onto it */
vi.mock('@/lib/db', () => {
  const query = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => (key === 'then' ? (done: (v: unknown) => void) => done(rows.queue.shift() ?? []) : query()),
      apply: () => query(),
    })
  return { db: { select: () => query() } }
})
vi.mock('next/cache', () => ({ unstable_cache: (run: unknown) => run }))
vi.mock('@/lib/read-page', async (original) => ({ ...(await original<object>()), readPage: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/choose-graphics', () => ({ chooseGraphics: vi.fn().mockResolvedValue(new Map()) }))
const generateText = vi.fn()
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme', productContext: 'PRIVATE CONTEXT' }), publicAbout: () => 'Acme' }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))

import type { LLMProvider } from '@/lib/llm/provider'
import { reportChoices, signalTopics, strongSignals } from '@/lib/signal-topics'
import { articlesBehind, writeTrendsIssue } from '@/lib/trend-issue'
import type { TrendReport } from '@/lib/trends'

const voice = { strategy: '', wording: '', covers: 'live events', publicAbout: 'Acme' }
const provider = { generateText } as unknown as LLMProvider
const WEEKS = ['2026-10-05', '2026-11-02', '2026-12-07']
const row = (id: string) => ({ id, url: `https://${id}.example.com/story`, contributor: `The ${id}`, summary: 'What changed', content: `Title ${id}\n${'Rates rose 12% in the city. '.repeat(100)}`, createdAt: new Date('2026-12-01'), publishedAt: new Date('2026-10-06') })
const trend = (name: string, ids: string[]) => ({
  title: `Title of ${name}`, direction: 'growing' as const, what: `What changed in ${name}`, why: `SECRET why of ${name}`, action: `SECRET action of ${name}`,
  evidence: ids.map((id, i) => ({ week: WEEKS[i], text: `SECRET note ${id}`, inputs: [id] })), signals: ['SECRET-signal'],
})
const report = (trends = [trend('hotels', ['a', 'b', 'c']), trend('staff', ['d', 'e'])]): TrendReport => ({
  quarter: '2026-Q4', writtenAt: '', weeks: WEEKS, read: 9, bottomLine: 'SECRET bottom line', sinceLast: 'SECRET since', trends, watch: [{ text: 'SECRET sign that changed', evidence: [{ week: WEEKS[2], text: 'SECRET', inputs: ['f'] }] }],
})
const answer = (patch: object = {}) => JSON.stringify({ headline: 'Prices moved', preview: 'P', intro: 'I', story: '## Hotels\n\nThey [rose 12%](S1), not 99%.\n\n## Staff\n\nSee [this](S4) and [that](https://evil.example).', links: '## Worth watching next\n\n- **Vans:** [soon](S6)', questions: ['q'], ...patch })

beforeEach(() => {
  rows.queue = []
  generateText.mockReset().mockResolvedValue(answer())
})

describe('an issue from the trend report', () => {
  it('takes what changed from the report, and leaves everything about the company in it', async () => {
    rows.queue = [['a', 'b', 'c', 'd', 'e', 'f'].map(row)]
    const issue = await writeTrendsIssue(report(), voice, provider)
    const { prompt } = generateText.mock.calls[0][0]
    expect(prompt).toContain('1. Title of hotels\nWhat changed in hotels\nArticles: S1, S2, S3')
    expect(prompt).toContain('WATCH: S6')
    expect(prompt).toContain('[S1] Title a\nPublished by The a, 2026-10-06')
    expect(prompt).not.toContain('SECRET')
    expect(issue).toMatchObject({ topic: 'Q4 2026 trends', headline: 'Prices moved', nearby: '', moment: '', by: 'distill' })
  })

  it('links only to its articles, names the ones it used, and lists a figure no article holds', async () => {
    rows.queue = [['a', 'b', 'c', 'd', 'e', 'f'].map(row)]
    const issue = await writeTrendsIssue(report(), voice, provider)
    expect(issue.story).toContain('[rose 12%](https://a.example.com/story)')
    expect(issue.story).not.toContain('evil')
    expect(issue.sources.map((s) => [s.id, s.link ?? false])).toEqual([['a', false], ['d', false], ['f', true]])
    expect(issue.check).toEqual(['99%'])
  })

  it('credits its articles when the AI linked none', async () => {
    rows.queue = [['a', 'b', 'd', 'e'].map(row)]
    generateText.mockResolvedValue(answer({ story: '## Hotels\n\nThey rose.', links: '' }))
    expect((await writeTrendsIssue(report(), voice, provider)).story).toContain('Read the original: [Title a](https://a.example.com/story)')
  })

  it('leaves out a trend that readers could only check for one week, and asks the AI nothing when too few are left', async () => {
    rows.queue = [['a', 'b', 'd'].map(row)]
    await expect(writeTrendsIssue(report(), voice, provider)).rejects.toThrow('Too few of the trends in the Q4 2026 report')
    expect(generateText).not.toHaveBeenCalled()
  })

  it('spreads the articles over the quarter, and takes the one that is about it', () => {
    const article = (title: string) => ({ title, summary: '' })
    const articles = new Map([['other', article('Phones and shopping')], ...['a', 'b', 'c', 'd', 'e'].map((id) => [id, article('Hotel rates')] as const)])
    const evidence = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ week: `2026-10-0${i + 1}`, text: '', inputs: ['private', 'other', id] })).reverse()
    articles.set('c', article('Hotel rates in cities'))
    expect(articlesBehind('Hotel rates rose in cities', evidence, articles).map((a) => a.id)).toEqual(['a', 'c', 'd'])
    expect(articlesBehind('Hotel rates rose in cities', evidence, articles, 1).map((a) => a.id)).toEqual(['c'])
    expect(articlesBehind('Staffing', evidence, articles)).toEqual([])
  })

  it('offers the reports from the Trends page, and says when one is not complete', async () => {
    rows.queue = [[{ key: 'trend_report_2026-Q4' }], [{ value: JSON.stringify(report()) }]]
    expect(await reportChoices()).toEqual([{ quarter: '2026-Q4', label: 'Q4 2026', trends: ['Title of hotels', 'Title of staff'], soFar: { weeks: 3, of: 13 } }])
  })
})

describe('starting from a signal', () => {
  const signal = (id: string, patch: object = {}) => ({ id, statement: `About ${id}`, themes: [id], strength: 1, impactScore: null, status: 'new', synthesisId: 'run', periodEnd: new Date('2026-12-28T08:00:00Z'), ...patch })

  it('lists the strongest open ones, each once, from the last run of each week', async () => {
    rows.queue = [[
      signal('weak'),
      signal('strong', { strength: 5, themes: ['Build it', 'pricing'] }),
      signal('again', { strength: 4, themes: ['build-it', 'pricing', 'other'], synthesisId: 'older', periodEnd: new Date('2026-12-21T08:00:00Z') }),
      signal('closed', { strength: 5, status: 'dismissed' }),
      signal('replaced', { strength: 5, synthesisId: 'first-try', periodEnd: new Date('2026-12-28T07:00:00Z') }),
    ]]
    expect((await strongSignals()).map((s) => s.id)).toEqual(['strong', 'weak'])
  })

  it('offers the question behind each, and leaves out one that holds none', async () => {
    rows.queue = [[signal('build', { strength: 5 }), signal('bug')]]
    generateText.mockImplementation(async ({ prompt }) => JSON.stringify({ topic: prompt.includes('build') ? 'Why not just build it yourself?' : '' }))
    expect(await signalTopics()).toEqual({ signals: [expect.objectContaining({ id: 'build', topic: 'Why not just build it yourself?' })], failed: false })
    expect(generateText.mock.calls[0][0].prompt).not.toContain('PRIVATE CONTEXT')
  })

  it('keeps the others when one fails, and says so when all do', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rows.queue = [[signal('build', { strength: 5 }), signal('hire')], [signal('build')], []]
    generateText.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce('{"topic":"Who is hiring?"}').mockRejectedValueOnce(new Error('busy'))
    expect(await signalTopics()).toMatchObject({ signals: [{ id: 'hire' }], failed: false })
    expect(await signalTopics()).toEqual({ signals: [], failed: true })
    expect(await signalTopics()).toEqual({ signals: [], failed: false })
  })
})
