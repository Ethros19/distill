import { lookup } from 'node:dns/promises'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { linear, rows, asked } = vi.hoisted(() => ({ linear: vi.fn(), rows: [] as object[], asked: [] as { where: unknown; order: unknown[]; limit: number }[] }))
vi.mock('@/lib/integration-config', () => ({ getLinearConfig: linear }))
vi.mock('@/lib/db', () => ({ db: { select: () => ({ from: () => ({ where: (where: unknown) => ({ orderBy: (...order: unknown[]) => ({ limit: async (limit: number) => (asked.push({ where, order, limit }), rows) }) }) }) }) } }))

import type { LLMProvider } from '@/lib/llm/provider'
import { checkWritten, loadNews, parsePick, pictureOf, writeNews, type Article } from '@/lib/paper/news'
import { loadNotes, writeNotes, type Heard } from '@/lib/paper/notes'
import { PaperOptionsSchema, daysLabel } from '@/lib/paper/options'
import { SIZES, drawLine, drawScene, printPhoto } from '@/lib/paper/pictures'
import { renderPaper, type Paper } from '@/lib/paper/render'
import { writeOwn } from '@/lib/paper/write-own'
import { TickerSchema, amount, readTicker, trendOf } from '@/lib/paper/ticker'
import { clock, coverLine, dueEdition, editionNow } from '@/lib/paper/when'
import { fromEdit, toBlocks, toEdit } from '@/lib/paper/words'
import { movedIn, projectDates, readWork, type IssueNode, type WorkGroup } from '@/lib/paper/work'
import { parseLines, plainLines } from '@/lib/paper/work-lines'
import { readPicture } from '@/lib/read-page'
import { ARTICLE_SOURCES } from '@/lib/source-roles'

const WEEKDAYS = { days: [1, 2, 3, 4, 5], hour: 7, timeZone: 'Europe/London' }
const at = (iso: string) => new Date(iso)
const provider = (...answers: (string | Error)[]) => {
  const generateText = vi.fn(async () => {
    const next = answers.shift() ?? ''
    if (next instanceof Error) throw next
    return next
  })
  return { provider: { generateText } as unknown as LLMProvider, generateText }
}

beforeEach(() => {
  rows.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
  linear.mockResolvedValue({ configured: true, apiKey: 'lin_test', teamId: 'team' })
})
afterEach(() => vi.unstubAllGlobals())

describe('which paper is due', () => {
  it('covers the day before, from 4 AM to 4 AM there', () => {
    expect(dueEdition(at('2026-12-31T05:20:00Z'), WEEKDAYS)).toEqual({ day: '2026-12-31', from: at('2026-12-30T04:00:00Z'), to: at('2026-12-31T04:00:00Z'), span: 1, sendAt: at('2026-12-31T07:00:00Z') })
  })

  it('covers the weekend on a Monday, and has none on a Saturday', () => {
    expect(dueEdition(at('2027-01-04T05:20:00Z'), WEEKDAYS)).toMatchObject({ day: '2027-01-04', from: at('2027-01-01T04:00:00Z'), span: 3 })
    expect(dueEdition(at('2027-01-02T05:20:00Z'), WEEKDAYS)).toBeNull()
  })

  it.each(['Pacific/Auckland', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Pacific/Honolulu'])('gives each day exactly one paper in %s, at every hour', (timeZone) => {
    for (let hour = 0; hour < 24; hour++) {
      const days = Array.from({ length: 6 }, (_, i) => dueEdition(new Date(Date.UTC(2027, 5, 1 + i, 5, 30)), { days: [0, 1, 2, 3, 4, 5, 6], hour, timeZone })?.day)
      expect(new Set(days).size).toBe(6)
      expect(days).not.toContain(undefined)
    }
  })

  it.each(['Europe/London', 'America/New_York', 'Pacific/Auckland', 'Australia/Lord_Howe'])('skips and repeats no day of a whole year in %s, also when the clocks change', (timeZone) => {
    for (let hour = 0; hour < 24; hour++) {
      const due = Array.from({ length: 365 }, (_, i) => dueEdition(new Date(Date.UTC(2027, 0, 1 + i, 5, i % 60)), { days: [0, 1, 2, 3, 4, 5, 6], hour, timeZone })!)
      due.slice(1).forEach((edition, i) => expect(Date.parse(edition.day) - Date.parse(due[i].day)).toBe(86_400_000))
      // Late by the three hours and a changed clock at most, and never more than a day early
      for (const [i, { sendAt }] of due.entries()) {
        const wait = (sendAt.getTime() - Date.UTC(2027, 0, 1 + i, 5, i % 60)) / 3_600_000
        expect(wait).toBeGreaterThan(-5.01)
        expect(wait).toBeLessThan(22.01)
      }
    }
  })

  it('makes up for a day that failed, but not for a long break', () => {
    const now = at('2026-12-31T05:00:00Z')
    expect(dueEdition(now, WEEKDAYS, at('2026-12-29T04:00:00Z'))).toMatchObject({ from: at('2026-12-29T04:00:00Z'), to: at('2026-12-31T04:00:00Z'), span: 2 })
    for (const since of ['2026-12-30T04:00:00Z', '2026-12-31T04:00:00Z', '2026-12-01T04:00:00Z']) expect(dueEdition(now, WEEKDAYS, at(since))).toMatchObject({ from: at('2026-12-30T04:00:00Z'), span: 1 })
  })

  it('keeps the hour when the clocks change', () => {
    expect(clock('2027-03-28', 'Europe/London', 7)).toEqual(at('2027-03-28T06:00:00Z'))
    expect(clock('2027-03-27', 'Europe/London', 7)).toEqual(at('2027-03-27T07:00:00Z'))
  })

  it('covers up to now when it is made before 4 AM', () => {
    const now = at('2026-12-31T01:30:00Z')
    expect(editionNow(now, WEEKDAYS)).toEqual({ day: '2026-12-31', from: at('2026-12-30T01:30:00Z'), to: now, span: 1 })
  })

  it('says what the figures are for', () => {
    expect(coverLine({ day: '2026-12-31', span: 1 })).toBe('on Wednesday, against Tuesday')
    expect(coverLine({ day: '2027-01-04', span: 3 })).toBe('from Friday to Sunday, against the 3 days before')
  })
})

describe('the settings', () => {
  it('is off and to nobody until someone decides', () => {
    expect(PaperOptionsSchema.parse({})).toMatchObject({ on: false, readers: [], hour: 7 })
  })
  it('takes each reader once and refuses what is not an address, a day or a zone', () => {
    expect(PaperOptionsSchema.parse({ readers: [' Ana@Acme.example', 'ana@acme.example'] }).readers).toEqual(['ana@acme.example'])
    for (const bad of [{ readers: ['ana'] }, { days: [] }, { days: [7] }, { timeZone: 'Mars/Base' }, { hour: 24 }]) expect(PaperOptionsSchema.safeParse(bad).success).toBe(false)
  })
  it('names a run of days', () => {
    expect([daysLabel([1, 2, 3, 4, 5]), daysLabel([1, 3]), daysLabel([0, 1, 2, 3, 4, 5, 6])]).toEqual(['Monday to Friday', 'Monday, Wednesday', 'Every day'])
  })
})

const figures = { source: 'app.acme.example', figures: [{ label: 'Signups', value: 3, before: 1 }, { label: 'AI spend', value: 1.09, before: 2.17, currency: 'USD' }] }
const edition = { day: '2026-12-31', from: at('2026-12-30T04:00:00Z'), to: at('2026-12-31T04:00:00Z'), span: 1 }

describe("the company's own figures", () => {
  it('asks for the time, and sends the key in a header only', async () => {
    const fetched = vi.fn<typeof fetch>(async () => Response.json(figures))
    vi.stubGlobal('fetch', fetched)
    expect(await readTicker('https://app.example.com/totals?team=1', 'secret', edition)).toMatchObject({ ...figures, lines: [] })
    const [url, init] = fetched.mock.calls[0]
    expect(String(url)).toBe('https://app.example.com/totals?team=1&from=2026-12-30T04%3A00%3A00.000Z&to=2026-12-31T04%3A00%3A00.000Z')
    expect(init).toMatchObject({ redirect: 'manual', headers: { Authorization: 'Bearer secret' } })
  })

  it.each(['http://app.acme.example', 'https://localhost/x', 'https://10.0.0.4/x', 'https://169.254.169.254/x'])('never asks %s', async (address) => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    await expect(readTicker(address, 'secret', edition)).rejects.toThrow('https://')
    expect(fetched).not.toHaveBeenCalled()
  })

  it.each([
    [new Response('', { status: 401 }), "didn't accept the key"],
    [new Response('', { status: 302, headers: { location: 'https://elsewhere.example' } }), 'answered with an error'],
    [new Response('x'.repeat(100_001)), 'more than the figures'],
    [new Response('<html>'), 'right format'],
    [Response.json({ ...figures, figures: [] }), 'figures'],
  ])('says what is wrong with an answer', async (answer, says) => {
    vi.stubGlobal('fetch', async () => answer)
    await expect(readTicker('https://app.example.com', null, edition)).rejects.toThrow(says)
  })

  it('takes a second row of bars only with one for each day', () => {
    const days = [{ day: '2026-12-29', value: 1 }, { day: '2026-12-30', value: 2 }]
    const ok = (values: number[]) => TickerSchema.safeParse({ ...figures, chart: { title: 'T', days, below: { title: 'B', values } } }).success
    expect([ok([1, 2]), ok([1]), ok([1, 2, 3]), ok([1, -2])]).toEqual([true, false, false, false])
  })

  it('compares the newest half of the days with the half before', () => {
    expect(trendOf([...Array(15).fill(1), ...Array(15).fill(3)])).toEqual({ days: 15, before: 1, now: 3 })
    expect(trendOf([100, ...Array(7).fill(1), ...Array(7).fill(2)])).toEqual({ days: 7, before: 1, now: 2 })
    expect(trendOf(Array(13).fill(1))).toBeNull()
  })

  it('writes amounts the way people do', () => {
    expect([amount(1.09, 'USD'), amount(1204), amount(12_345.6, 'GBP')]).toEqual(['$1.09', '1,204', '£12,346'])
  })
})

const state = (name: string, type = name === 'Done' ? 'completed' : 'started') => ({ name, type })
const issue = (identifier: string, now: string, moves: [string, string][] = [], labels: string[] = []): IssueNode => ({
  identifier,
  title: `Title of ${identifier}`,
  url: `https://linear.app/acme/issue/${identifier}/title-of-it`,
  state: state(now),
  labels: { nodes: labels.map((name) => ({ name })) },
  history: { nodes: moves.map(([createdAt, to]) => ({ createdAt, toState: to ? (to === 'Backlog' ? state(to, 'backlog') : state(to)) : null })) },
})

describe('the work', () => {
  it('goes by the last move inside the time, not by where it is now', () => {
    const groups = movedIn(
      [
        issue('A-1', 'Done', [['2026-12-31T09:00:00Z', 'Done'], ['2026-12-30T12:00:00Z', 'Review'], ['2026-12-30T10:00:00Z', 'Doing']]),
        issue('A-2', 'Done', [['2026-12-30T12:00:00Z', 'Done']]),
        issue('A-3', 'Backlog', [['2026-12-30T12:00:00Z', 'Backlog']]),
        // Someone only changed a label
        issue('A-4', 'Done', [['2026-12-30T12:00:00Z', '']]),
        issue('A-5', 'Done', [['2026-12-29T12:00:00Z', 'Done']]),
      ],
      edition,
    )
    expect(groups.map((g) => [g.state, g.finished, g.items.map((i) => i.id)])).toEqual([
      ['Done', true, ['A-2']],
      ['Review', false, ['A-1']],
    ])
    expect(groups[0].items[0].url).toBe('https://linear.app/acme/issue/A-2')
  })

  it('only counts security work that is not out, also when it was opened again', () => {
    const move = (to: string): [string, string][] => [['2026-12-30T12:00:00Z', to]]
    const groups = movedIn([issue('A-1', 'Doing', move('Doing'), ['Area: Security']), issue('A-2', 'Doing', move('Done'), ['security']), issue('A-3', 'Done', move('Done'), ['Vulnerability'])], edition)
    expect(groups.map((g) => [g.state, g.hidden, g.items.map((i) => i.id)])).toEqual([
      ['Done', 1, ['A-3']],
      ['Doing', 1, []],
    ])
    expect(JSON.stringify(groups)).not.toMatch(/A-1|A-2/)
  })

  it.each(['Fix login bypass', 'Stored XSS in avatars', 'API key exposed in logs', 'Close the token leak', 'CVE-2026-1234'])('hides "%s" without a label', (title) => {
    const [group] = movedIn([{ ...issue('A-1', 'Doing', [['2026-12-30T12:00:00Z', 'Doing']]), title }], edition)
    expect(group).toMatchObject({ hidden: 1, items: [] })
    const [project] = projectDates([{ name: title, url: 'https://linear.app/acme/project/fix-it', targetDate: '2026-12-31', progress: 0.5, status: { type: 'started' } }]).dated
    expect(project).toMatchObject({ name: 'Security work', url: 'https://linear.app', done: 50 })
  })

  it('sorts projects by date, and the ones without by how far they are', () => {
    const project = (name: string, targetDate: string | null, progress: number, type = 'started') => ({ name, url: 'https://linear.app/p', targetDate, progress, status: { type } })
    const { dated, undated } = projectDates([project('Late', '2026-12-01', 0.5), project('Early', '2026-06-01', 0.253), project('Done', '2026-01-01', 1, 'completed'), project('Close', null, 0.8), project('Far', null, 0.79)])
    expect(dated.map((d) => [d.name, d.done])).toEqual([['Early', 25], ['Late', 50]])
    expect(undated.map((d) => d.name)).toEqual(['Close', 'Far'])
  })

  it('has no project that is paused or not planned yet, whatever the team calls it', () => {
    const project = (name: string, type: string, targetDate: string | null = '2026-12-01') => ({ name, url: 'https://linear.app/p', targetDate, progress: 0.9, status: { type } })
    const { dated, undated } = projectDates([project('Under way', 'started'), project('Planned', 'planned'), project('Paused', 'paused'), project('Paused in the backlog', 'backlog'), project('Dropped', 'canceled'), project('Paused, no date', 'backlog', null), project('Close', 'started', null)])
    expect(dated.map((d) => d.name)).toEqual(['Under way'])
    expect(undated.map((d) => d.name)).toEqual(['Close'])
  })

  it('asks Linear for one team only, page by page, and fails loudly', async () => {
    const asked: { query: string; variables: { after: string | null; filter: object } }[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      asked.push(body)
      const more = body.query.includes('history') && !body.variables.after
      return Response.json({ data: { found: { pageInfo: { hasNextPage: more, endCursor: more ? 'next' : null }, nodes: body.query.includes('issues(') ? [issue(more ? 'A-1' : 'A-2', 'Review', [['2026-12-30T12:00:00Z', 'Review']])] : [] } } })
    })
    const work = await readWork(edition, ['Review'])
    expect(work?.moved[0].items.map((i) => i.id)).toEqual(['A-1', 'A-2'])
    expect(asked.every(({ variables }) => JSON.stringify(variables.filter).includes('"eq":"team"'))).toBe(true)
    expect(asked.find(({ query }) => query.includes('history'))?.variables.filter).toMatchObject({ updatedAt: { gte: edition.from.toISOString() } })
    expect(asked.find(({ query }) => query.includes('issues(') && !query.includes('history'))?.variables.filter).toMatchObject({ state: { name: { in: ['Review'] } } })

    vi.stubGlobal('fetch', async () => Response.json({ errors: [{ message: 'Rate limited' }] }, { status: 400 }))
    await expect(readWork(edition, [])).rejects.toThrow('Rate limited')
    linear.mockResolvedValue({ configured: false })
    expect(await readWork(edition, [])).toBeNull()
  })
})

const item = (id: string) => ({ id, title: `Title of ${id}`, url: `https://linear.app/${id}` })
const groups: WorkGroup[] = [
  { state: 'Done', finished: true, items: [item('A-1'), item('A-2')], hidden: 0 },
  { state: 'Review', finished: false, items: [item('A-3')], hidden: 2 },
]

describe('the wording of the work', () => {
  const lines = (...all: [string[], string][]) => JSON.stringify({ lines: all.map(([ids, text]) => ({ ids, text })) })
  it('puts lines back in their own group', () => {
    expect(parseLines(lines([['A-3'], 'Third.'], [['A-1', 'A-2'], 'Both']), groups).map((s) => [s.state, s.hidden, s.lines.map((l) => [l.text, l.items.length])])).toEqual([
      ['Done', 0, [['Both', 2]]],
      ['Review', 2, [['Third', 1]]],
    ])
  })
  it.each([
    ['one is missing', lines([['A-1'], 'x'], [['A-2'], 'y'])],
    ['one is made up', lines([['A-1', 'A-2'], 'x'], [['A-3'], 'y'], [['A-9'], 'z'])],
    ['one is used twice', lines([['A-1', 'A-2'], 'x'], [['A-3'], 'y'], [['A-1'], 'z'])],
    ['finished and open work are mixed', lines([['A-1', 'A-3'], 'x'], [['A-2'], 'y'])],
  ])('refuses an answer when %s', (_, answer) => {
    expect(() => parseLines(answer, groups)).toThrow()
  })
  it('falls back to the titles', async () => {
    const { provider: down, generateText } = provider(new Error('down'), '{"lines": []}')
    expect((await plainLines(groups, down, ''))[0].lines.map((l) => l.text)).toEqual(['Title of A-1', 'Title of A-2'])
    expect(generateText).toHaveBeenCalledTimes(2)
  })
})

const article = (n: number, content = `Rates rose ${n} percent on Monday.`): Article => ({ url: `https://news.example.com/${n}`, publication: 'The News', title: `Story ${n}`, summary: `Summary ${n}`, content, stream: 'tech', at: at('2026-12-30T12:00:00Z') })
const desk = { about: 'Acme bakes bread.', wording: '', subjectOf: () => 'Technology' }

describe('the news', () => {
  it('takes each address once, leaves out told and private ones, and cleans a feed name', async () => {
    const row = (url: string | null) => ({ url, contributor: 'The News → Email', summary: null, content: 'A title\nThe rest', stream: null, createdAt: at('2026-12-30T12:00:00Z'), publishedAt: null })
    rows.push(row('https://news.example.com/1'), row('https://news.example.com/1'), row('https://news.example.com/2'), row('http://localhost/3'), row(null))
    const found = await loadNews(at('2026-12-30T00:00:00Z'), ['https://news.example.com/2'])
    expect(found.map((a) => [a.url, a.title, a.publication])).toEqual([['https://news.example.com/1', 'A title', 'The News']])
  })

  it('asks only for published articles, and only for new ones', async () => {
    asked.length = 0
    await loadNews(at('2026-12-30T00:00:00Z'), [], 3)
    const { sql, params } = new PgDialect().sqlToQuery(asked[0].where as SQL)
    expect(sql).toMatch(/"inputs"\."created_at" >= \$1 and .*"inputs"\."published_at" >= \$2.*"inputs"\."source" in \(/)
    expect(params).toEqual(['2026-12-30T00:00:00.000Z', '2026-12-27T00:00:00.000Z', ...ARTICLE_SOURCES])
    expect(ARTICLE_SOURCES).not.toEqual(expect.arrayContaining(['email']))
    expect(asked[0].limit).toBe(450)
  })

  it('credits an article that was added by hand to its site', async () => {
    rows.push({ url: 'https://www.paper.example.com/1', contributor: 'dashboard', summary: null, content: 'T', stream: null, createdAt: new Date(), publishedAt: null })
    expect((await loadNews(new Date()))[0].publication).toBe('paper.example.com')
  })

  it('gives an article one job, and drops a number that is not on the list', () => {
    expect(parsePick('{"lead": 2, "second": 2, "stories": [9, 1, 2, 3], "also": [3]}', ['a', 'b', 'c'])).toEqual({ lead: 'b', second: null, stories: ['a', 'c'], also: [] })
  })

  it('finds a figure that the article does not have', () => {
    const lead = { article: 1, headline: 'Rates up', standfirst: 'S', paragraphs: ['Rates rose 12 percent.'], forUs: '', drawing: [] }
    const sources = [{ title: 'T', text: 'Rates rose 4 percent.' }]
    expect(checkWritten({ lead, stories: [], also: [] }, sources, '').has(1)).toBe(true)
    expect(checkWritten({ lead: { ...lead, paragraphs: ['Rates rose 4 percent.'] }, stories: [], also: [] }, sources, '').size).toBe(0)
    expect(checkWritten({ stories: [], also: [{ article: 5, text: 'x' }] }, sources, '').has(5)).toBe(true)
  })

  it('tells a story in the stored words when the figures stay wrong', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }))
    const written = (figure: number) => JSON.stringify({ lead: { article: 1, headline: 'Rates jump', standfirst: 'Costs follow', paragraphs: [`Rates rose ${figure} percent.`], forUs: 'Check it.', drawing: ['bot'] } })
    const { provider: wrong, generateText } = provider('{"lead": 1}', written(99), written(99))
    const news = await writeNews([article(1)], { ...desk, provider: wrong })
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(news.lead).toMatchObject({ headline: 'Story 1', paragraphs: ['Summary 1'], standfirst: '', forUs: '' })

    const { provider: right } = provider('{"lead": 1}', written(99), written(1))
    expect((await writeNews([article(1)], { ...desk, provider: right })).lead).toMatchObject({ headline: 'Rates jump', forUs: 'Check it.', picture: { credit: 'Drawing: Distill' } })
  })

  it("uses the article's photo at its full address, but not a site's logo", async () => {
    const photo = await sharp({ create: { width: 800, height: 500, channels: 3, background: '#888' } }).jpeg().toBuffer()
    const long = `https://img.example.com/${'a'.repeat(300)}.jpg?w=1&h=2`
    const page = (image: string) => new Response(`<meta property="og:image" content="${image.replace(/&/g, '&amp;')}"><article><p>Rates rose.</p></article>`, { headers: { 'content-type': 'text/html' } })
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: URL | string) => {
      asked.push(String(url))
      if (String(url).startsWith('https://img.example.com')) return new Response(new Uint8Array(photo), { headers: { 'content-type': 'image/jpeg' } })
      return page(String(url).endsWith('/1') ? long : 'https://img.example.com/logo.jpg')
    })
    const written = JSON.stringify({ stories: [1, 2].map((n) => ({ article: n, headline: `H${n}`, paragraphs: ['Rates rose.'], drawing: ['bot'] })) })
    const { stories } = await writeNews([article(1), article(2)], { ...desk, provider: provider('{"stories": [1, 2]}', written).provider })
    expect(stories.map((s) => s.picture?.credit)).toEqual(['Picture: The News', 'Drawing: Distill'])
    expect(asked).toContain(long)
    expect(asked).not.toContain('https://img.example.com/logo.jpg')
  })

  it('reads the address of a picture, and nothing that is not one', () => {
    const url = new URL('https://news.example.com/a/b')
    expect(pictureOf({ url, html: '<meta name="twitter:image" content="/p.jpg">' })).toBe('https://news.example.com/p.jpg')
    expect(pictureOf({ url, html: '<meta property="og:image" content="http://">' })).toBeNull()
    expect(pictureOf({ url, html: '' })).toBeNull()
  })
})

const input = (id: string, source: string, content: string, more = {}) => ({ id, source, contributor: 'Rae Moss <rae@acme.example>', content, createdAt: at('2026-12-30T10:00:00Z'), publishedAt: null, ...more })
const heard = (n: number, text: string, more: Partial<Heard> = {}): Heard => ({ input: `in-${n}`, kind: 'email', title: `Subject ${n}`, from: `Email from Rae, Dec ${n}`, url: '', text, ...more })
const told = (...notes: [number, string, string][]) => JSON.stringify({ notes: notes.map(([note, headline, text]) => ({ note, headline, text })) })

describe('the words of a story', () => {
  it('come apart in the pieces they are printed in', () => {
    expect(toBlocks('One.\n\n&nbsp;\n\n1. a\n2. b\n   - c\n\n\nTwo\nlines.\n')).toEqual(['One.', '1. a\n2. b\n   - c', 'Two\nlines.'])
    expect(toBlocks(' \n ')).toEqual([])
  })

  it('stay plain text until someone changes them', () => {
    const plain = { paragraphs: ['A *star* and a_b <b> [x](y).', '# 1 in the list'] }
    const shown = toEdit(plain)
    expect(fromEdit(shown, plain)).toEqual(plain)
    expect(fromEdit(`${shown} More.`, plain)).toMatchObject({ rich: true })
    // Shown as they were, and not as formatting
    const { html } = renderPaper({ ...paper, news: { ...paper.news, second: { ...story, ...fromEdit(`${shown} More.`, plain) } } })
    expect(html).toContain('A *star* and a_b &lt;b&gt; [x](y).')
    expect(html).toContain('# 1 in the list More.')
  })

  it('print lists, links and bold words, and nothing that can run', () => {
    const rich = { rich: true, paragraphs: toBlocks('Ready **soon**, see [the show](https://show.example).\n\n1. Book\n2. Print\n\n[bad](javascript:alert(1)) <script>alert(1)</script>\n\n![a cat](/product-picture/0123456789abcdef0123456789abcdef)') }
    for (const news of [{ ...paper.news, second: { ...story, ...rich } }, { ...paper.news, lead: { ...paper.news.lead!, forUs: '', ...rich } }]) {
      const { html } = renderPaper({ ...paper, news })
      expect(html).toContain('<strong>soon</strong>')
      expect(html).toMatch(/<a href="https:\/\/show\.example"[^>]*>the show<\/a>/)
      expect(html).toMatch(/<ol [^>]*><li [^>]*>Book<\/li>/)
      expect(html).not.toMatch(/javascript:|<script|product-picture/)
    }
  })
})

describe('an article written from notes', () => {
  const seed = { headline: 'We are off to the show', standfirst: '', notes: 'Stand 12, 19 to 21 January. Ask Rae for a pass.', text: '', lead: true }
  const answer = (words: object) => JSON.stringify({ headline: 'Another one', standfirst: 'Come and see us', paragraphs: ['We are on stand 12.'], ...words })
  const write = (from: LLMProvider, part: object = {}) => writeOwn({ ...seed, ...part }, { provider: from, about: 'Acme bakes bread.', wording: '' })

  it('keeps the words that were given, and writes the ones that were not', async () => {
    const { provider: ai, generateText } = provider(answer({}), answer({}), answer({}))
    expect(await write(ai)).toEqual({ headline: 'We are off to the show', standfirst: 'Come and see us', paragraphs: ['We are on stand 12.'], check: [] })
    expect(generateText).toHaveBeenCalledTimes(1)
    expect(await write(ai, { headline: '' })).toMatchObject({ headline: 'Another one' })
    // Only the lead has a line under its headline
    expect(await write(ai, { lead: false })).toMatchObject({ standfirst: '' })
  })

  it('asks again for a figure that is not in the notes, and then names it', async () => {
    const wrong = answer({ paragraphs: ['We expect 400 visitors.'] })
    const { provider: better } = provider(wrong, answer({}))
    expect(await write(better)).toMatchObject({ paragraphs: ['We are on stand 12.'], check: [] })
    const { provider: stubborn, generateText } = provider(wrong, wrong)
    expect((await write(stubborn)).check).toEqual(['400'])
    expect(generateText).toHaveBeenCalledTimes(2)
  })

  it('keeps a list as a list, without taking its numbers for figures', async () => {
    const list = answer({ paragraphs: ['Two things are left.\n\n1. Book the hotel\n2. Print the flyers'] })
    expect(await write(provider(list).provider)).toMatchObject({ paragraphs: ['Two things are left.', '1. Book the hotel\n2. Print the flyers'], check: [] })
  })

  it('links only to an address that was given', async () => {
    const linked = answer({ paragraphs: ['See [the show](https://show.example/a) and [this](https://evil.example/b) ![x](https://evil.example/c).'] })
    expect((await write(provider(linked).provider, { notes: 'https://show.example/a' })).paragraphs).toEqual(['See [the show](https://show.example/a) and this x.'])
  })

  it('tries once more after a bad answer, keeps a usable first one, and then says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await write(provider('Sorry', answer({})).provider)).toMatchObject({ check: [] })
    expect((await write(provider(answer({ paragraphs: ['All 400 of us.'] }), 'Sorry').provider)).check).toEqual(['400'])
    await expect(write(provider('Sorry', 'Sorry').provider)).rejects.toThrow()
  })
})

describe('what people told the team', () => {
  it('names where each came from, and leaves out what was told', async () => {
    const call = 'Call notes: Budget review\nDate: 2026-12-29\nGranola: https://notes.granola.ai/d/ab-12\n\nThey like it.'
    rows.push(input('b', 'granola', call, { publishedAt: at('2026-12-30T01:00:00Z') }), input('c', 'phone_call', 'She called.'), input('a', 'email', '[Support] Hello\nHi.'), input('d', 'paste', 'A thought.', { contributor: 'Bo' }), input('e', 'email', 'Old news.'), input('f', 'paste', 'Another.', { contributor: 'dashboard' }))
    const found = await loadNotes(at('2026-12-30T00:00:00Z'), ['note:e', 'https://news.example.com/1'], 'America/New_York')
    expect(found.map((h) => [h.input, h.kind, h.from])).toEqual([
      ['b', 'call', 'Call: Budget review, Dec 29'],
      ['c', 'call', 'Call: Rae Moss, Dec 30'],
      ['a', 'email', 'Email from Rae Moss, Dec 30'],
      ['d', 'note', 'Note: Bo, Dec 30'],
      ['f', 'note', 'Note, Dec 30'],
    ])
    expect(found.map((h) => h.url)).toEqual(['https://notes.granola.ai/d/ab-12', '', '', '', ''])
  })

  it('takes a link from a call that was imported only, and only to Granola', async () => {
    rows.push(input('a', 'email', 'Hi\nGranola: https://notes.granola.ai/d/ab-12'), input('b', 'granola', 'Call notes: X\nGranola: https://notes.granola.ai.evil.example/d/1'), input('c', 'granola', 'Call notes: X\nGranola: javascript:alert(1)'))
    expect((await loadNotes(at('2026-12-30T00:00:00Z'), [], 'UTC')).map((h) => h.url)).toEqual(['', '', ''])
  })

  it('asks for calls first, for no articles, work items or posts, and only for new ones', async () => {
    await loadNotes(at('2026-12-30T00:00:00Z'), [], 'UTC')
    expect(new PgDialect().sqlToQuery(asked.at(-1)!.order[0] as SQL)).toMatchObject({ sql: '"inputs"."source" in ($1, $2, $3) desc', params: ['granola', 'meeting', 'phone_call'] })
    const { sql, params } = new PgDialect().sqlToQuery(asked.at(-1)!.where as SQL)
    expect(sql).toContain('"inputs"."source" not in')
    expect(sql).toContain('"inputs"."feed_url" is null')
    expect(params).toEqual(expect.arrayContaining([...ARTICLE_SOURCES, 'linear', 'linear-document', 'linkedin', '2026-12-30T00:00:00.000Z', '2026-12-27T00:00:00.000Z']))
  })

  it('does not ask the AI when nobody said anything', async () => {
    const { provider: p, generateText } = provider()
    expect(await writeNotes([], { ...desk, provider: p })).toEqual([])
    expect(generateText).not.toHaveBeenCalled()
  })

  it('uses each note once, drops one that is not on the list, and prints six at most', async () => {
    const all = Array.from({ length: 8 }, (_, i) => heard(i + 1, 'We want it.'))
    const { provider: p } = provider(told([1, 'One', 'A.'], [1, 'Again', 'B.'], [99, 'Made up', 'C.'], ...[2, 3, 4, 5, 6, 7].map((n): [number, string, string] => [n, 'More', 'D.'])))
    expect((await writeNotes(all, { ...desk, provider: p })).map((n) => n.input)).toEqual(['in-1', 'in-2', 'in-3', 'in-4', 'in-5', 'in-6'])
  })

  it('points to its source when a figure stays wrong', async () => {
    const wrong = told([1, 'Rae pays more', 'Rae will pay $900.'], [2, 'Cy pays', 'Cy will pay $40.'])
    const { provider: p, generateText } = provider(wrong, wrong)
    const notes = await writeNotes([heard(1, 'We will pay $40.'), heard(2, 'We will pay $40.')], { ...desk, provider: p })
    expect(notes.map((n) => [n.headline, n.text])).toEqual([['Subject 1', expect.stringContaining('read it at its source')], ['Cy pays', 'Cy will pay $40.']])
    expect(generateText).toHaveBeenCalledTimes(2)
    expect((generateText.mock.calls as unknown as [{ prompt: string }][])[1][0].prompt).toContain('$900')
  })

  it('gives a call that was passed over twice the place of the last email', async () => {
    const all = [...[1, 2, 3].map((n) => heard(n, 'We want it.', { kind: 'call' })), ...[4, 5, 6, 7].map((n) => heard(n, 'Hello.'))]
    const answer = told(...[4, 1, 5, 2, 6, 7].map((n): [number, string, string] => [n, `Item ${n}`, 'A.']))
    const { provider: p, generateText } = provider(answer, answer)
    const notes = await writeNotes(all, { ...desk, provider: p })
    expect(generateText).toHaveBeenCalledTimes(2)
    expect(notes.map((n) => n.headline)).toEqual(['Item 4', 'Item 1', 'Item 5', 'Item 2', 'Item 6', 'Subject 3'])
  })

  it('does not ask again when six calls fill the section', async () => {
    const all = Array.from({ length: 8 }, (_, i) => heard(i + 1, 'We want it.', { kind: 'call' }))
    const { provider: p, generateText } = provider(told(...[1, 2, 3, 4, 5, 6].map((n): [number, string, string] => [n, `Item ${n}`, 'A.'])))
    expect(await writeNotes(all, { ...desk, provider: p })).toHaveLength(6)
    expect(generateText).toHaveBeenCalledTimes(1)
  })

  it('asks again for a call that was passed over, but not for an email', async () => {
    const notes = [heard(1, 'We want it.', { kind: 'call' }), heard(2, 'Hello.', { kind: 'call' }), heard(3, 'Buy this.')]
    const { provider: p, generateText } = provider(told([1, 'One', 'A.']), told([1, 'One', 'A.'], [2, 'Two', 'B.']))
    expect((await writeNotes(notes, { ...desk, provider: p })).map((n) => n.input)).toEqual(['in-1', 'in-2'])
    const [, [{ prompt }]] = generateText.mock.calls as unknown as [{ prompt: string }][]
    expect(prompt).toContain('Note 2 is a call')
    expect(prompt).not.toContain('Note 3 is')
  })

  it('tries once more after a bad answer, and then says so', async () => {
    const good = provider('no', told([1, 'Rae asks', 'Rae asks.']))
    expect(await writeNotes([heard(1, 'Can we?')], { ...desk, provider: good.provider })).toHaveLength(1)
    // What a customer said must not end up in the logs with the error
    const leak = '{"notes": [Rae is leaving us}'
    await expect(writeNotes([heard(1, 'Can we?')], { ...desk, provider: provider(leak, leak).provider })).rejects.toThrow(/^The answer about the notes was not the JSON that was asked for$/)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/Rae|leaving/)
  })
})

describe('the pictures', () => {
  it('prints in two colours at a fixed size', async () => {
    const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#4080c0' } }).png().toBuffer()
    for (const png of [await printPhoto(photo, 'story'), await drawScene(['bot'], 'story')]) {
      const image = sharp(png!)
      expect(await image.metadata()).toMatchObject({ format: 'png', ...SIZES.story })
      const { data } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true })
      expect(new Set(Array.from({ length: data.length / 3 }, (_, i) => data.subarray(i * 3, i * 3 + 3).toString('hex'))).size).toBeLessThanOrEqual(2)
    }
  })
  it.each([
    ['127.0.0.1', 4],
    ['10.1.2.3', 4],
    ['169.254.169.254', 4],
    ['::1', 6],
    ['::ffff:192.168.0.1', 6],
    ['fd00::1', 6],
  ])('never fetches one from a public name that leads to %s', async (address, family) => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    vi.mocked(lookup).mockResolvedValueOnce([{ address: '93.184.215.14', family: 4 }, { address, family }] as never)
    expect(await readPicture('https://img.example.com/a.jpg')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })
  it('checks again where it is sent on to', async () => {
    const fetched = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://wiki.corp/a.jpg' } }))
    vi.stubGlobal('fetch', fetched)
    expect(await readPicture('https://img.example.com/a.jpg')).toBeNull()
    expect(fetched).toHaveBeenCalledTimes(1)
  })
  it('refuses a logo, a drawing in code and a broken file', async () => {
    const small = await sharp({ create: { width: 120, height: 120, channels: 3, background: '#000' } }).png().toBuffer()
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600"/></svg>')
    for (const bad of [small, svg, Buffer.from('no picture')]) expect(await printPhoto(bad, 'story')).toBeNull()
  })
})

const nasty = '<script>alert("x")</script>'
const story = { headline: nasty, paragraphs: [nasty], url: 'https://news.example.com/"onclick="x', publication: nasty, stream: 'tech', picture: { png: Buffer.from('p'), alt: nasty, credit: nasty } }
const paper: Paper = {
  name: nasty.slice(0, 40),
  edition,
  company: nasty,
  subjectOf: () => nasty,
  news: { lead: { ...story, standfirst: nasty, forUs: nasty }, second: story, stories: [story, story, story], also: [{ text: nasty, url: story.url, publication: nasty, stream: null }] },
  ticker: TickerSchema.parse({ source: nasty, figures: [{ label: '<b>x</b>', value: 1 }], chart: { title: nasty, note: nasty, days: [{ day: '2026-12-29', value: 0 }, { day: '2026-12-30', value: 0 }], below: { title: nasty, values: [0, 1] } }, table: { title: nasty, rows: [{ label: nasty, note: '<i>', value: 1 }] }, lines: [nasty] }),
  work: { moved: [{ state: nasty, finished: false, hidden: 1, lines: [{ text: nasty, items: [{ id: nasty, title: '', url: story.url }] }] }], waiting: [], dated: [{ name: nasty, url: story.url, due: '2026-12-01', done: 40 }], undated: [{ name: nasty, url: story.url, due: null, done: 90 }] },
  notes: [{ input: 'a', headline: nasty, text: nasty, from: nasty, url: 'https://notes.granola.ai/"onclick="x' }, { input: 'b', headline: 'Rae asks', text: 'For more.', from: 'Email from Rae, Dec 30', url: '' }],
  missing: [nasty],
}

describe('the page', () => {
  it('lets no word from outside become code', () => {
    const { html } = renderPaper(paper)
    expect(html).not.toContain('<script')
    expect(html).not.toContain('"onclick="')
    expect(html).not.toMatch(/<b>x<\/b>|<i><\/td>/)
    expect(html).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('attaches exactly the pictures it shows', () => {
    const { html, pictures } = renderPaper(paper)
    expect([...html.matchAll(/cid:([\w-]+)/g)].map((m) => m[1]).sort()).toEqual(pictures.map((p) => p.id))
    expect(pictures).toHaveLength(5)
  })

  it('prints an article without a source, or with only a headline, as it is', () => {
    const own = { ...story, headline: 'Happy New Year', paragraphs: [], url: '', publication: '', picture: { png: Buffer.from('p'), alt: '', credit: '' } }
    const { html } = renderPaper({ ...paper, news: { lead: { ...own, standfirst: '', forUs: '' }, second: { ...own, paragraphs: ['Hello.'] }, stories: [], also: [] } })
    expect(html).not.toContain('href=""')
    expect(html).not.toContain('<p style="margin:5px 0 13px')
    expect(html).toContain('alt="Happy New Year"')
    expect(html).toContain('Hello.')
  })

  it('stays under the size where Gmail cuts an email off', () => {
    const long = { ...story, paragraphs: Array.from({ length: 3 }, () => 'word & '.repeat(1500)) }
    const { html, pictures } = renderPaper({ ...paper, news: { ...paper.news, stories: [long, long, long] } })
    expect(Buffer.byteLength(html)).toBeLessThan(102_000)
    expect(html.match(/word/g)!.length).toBeGreaterThan(0)
    expect([...html.matchAll(/cid:/g)]).toHaveLength(pictures.length)
  })

  it('draws one graph under the figures, with every day in it', () => {
    const days = Array.from({ length: 30 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, value: i === 25 ? 4.75 : i % 2 }))
    const chart = { title: 'AI spend per day', currency: 'USD', days, below: { title: 'Customers in per day', values: days.map((_, i) => i % 3) } }
    const { html } = renderPaper({ ...paper, ticker: TickerSchema.parse({ ...figures, chart }) })
    expect(html.match(/title="Dec \d+: /g)).toHaveLength(60)
    expect(html).toContain('title="Dec 26: $4.75"')
    expect(html.indexOf('AI spend per day')).toBeLessThan(html.indexOf('class="lead"'))
    expect(html).toContain('a day in the last 15 days')
    // Every row of a table has to fill the same 30 columns
    for (const row of html.match(/<tr[^>]*>(?:<td colspan[^>]*>[^<]*<\/td>)+<\/tr>/g)!) expect([...row.matchAll(/colspan="(\d+)"/g)].reduce((n, m) => n + Number(m[1]), 0)).toBe(30)
  })

  it('draws the first figure as a line when there is a picture of it, over bars for the second', async () => {
    const days = [2, 0, 4.75, 1].map((value, i) => ({ day: `2026-12-0${i + 1}`, value }))
    const chart = { title: 'AI spend per day', currency: 'USD', days, below: { title: 'Customers in per day', values: [1, 2, 0, 3] } }
    const line = await drawLine(days.map((d) => d.value))
    const { html, pictures } = renderPaper({ ...paper, line, ticker: TickerSchema.parse({ ...figures, chart }) })
    expect(pictures[0]).toEqual({ id: 'graph', png: line })
    expect(html.match(/src="cid:graph"/g)).toHaveLength(1)
    // Said in words too, for whoever doesn't see the picture
    expect(html).toContain('alt="Line graph, Dec 1 to Dec 4. Highest: $4.75 on Dec 3. Last: $1.00 on Dec 4."')
    expect(html.match(/title="Dec \d+: /g)).toHaveLength(4)
    expect(html).not.toContain('title="Dec 3: $4.75"')
    // Without a graph there is nothing to attach
    expect(renderPaper({ ...paper, line, ticker: TickerSchema.parse(figures) }).pictures.map((x) => x.id)).not.toContain('graph')
  })

  it.each([[[2, 0, 4.75, 1]], [Array(30).fill(0)]])('draws a line from edge to edge, with the baseline below: %j', async (values) => {
    const { data, info } = await sharp(await drawLine(values)).greyscale().raw().toBuffer({ resolveWithObject: true })
    const dark = (i: number) => {
      const x = Math.floor(((i + 0.5) / values.length) * info.width)
      for (let y = 0; y < info.height; y++) if (data[(y * info.width + x) * info.channels] < 90) return y / info.height
      return 1
    }
    const top = Math.max(...values)
    values.forEach((v, i) => expect(Math.abs(dark(i) - (top ? 1 - v / top : 1))).toBeLessThan(0.1))
  })

  it('marks the articles for the screen only, and says which are in it', () => {
    const named = { ...paper, news: { lead: { ...paper.news.lead!, id: 'story-1' }, second: null, stories: [{ ...story, id: 'story-2' }], also: [{ ...paper.news.also[0], id: 'brief-1' }] } }
    const marked = (html: string) => new Set([...html.matchAll(/data-article="([^"]+)"/g)].map((m) => m[1]))
    expect([...marked(renderPaper(named, { marks: true }).html)].sort()).toEqual(['brief-1', 'story-1', 'story-2'])
    expect(renderPaper(named)).toMatchObject({ html: expect.not.stringContaining('data-article'), articles: ['story-1', 'story-2', 'brief-1'] })
    const long = { ...named.news.stories[0], paragraphs: ['word '.repeat(25_000)] }
    expect(renderPaper({ ...named, news: { ...named.news, stories: [long] } }).articles).not.toContain('story-2')
  })

  it('prints what people told the team first inside, each with where it came from', () => {
    const { html, articles } = renderPaper({ ...paper, company: 'Acme', notes: paper.notes!.map((n, i) => ({ ...n, id: `note-${i + 1}` })) }, { marks: true })
    expect(html.indexOf('>Inside Acme</div>')).toBeLessThan(html.indexOf('>The numbers</div>'))
    expect(html).toContain('data-article="note-2"')
    expect(html).toMatch(/>Email from Rae, Dec 30<\/p>/)
    expect(articles).toEqual(expect.arrayContaining(['note-1', 'note-2']))
    expect(html).toContain('your calls and emails')
  })

  it('keeps its two columns about as long as each other, in order', () => {
    const notes = [900, 100, 100, 100].map((long, i) => ({ input: `${i}`, headline: `Item ${i}`, text: 'w'.repeat(long), from: 'A', url: '' }))
    const { html } = renderPaper({ ...paper, notes })
    const right = html.indexOf('class="col col2"', html.indexOf('Item 0'))
    expect([0, 1, 2, 3].map((i) => html.indexOf(`Item ${i}`) > right)).toEqual([false, true, true, true])
  })

  it('runs the lead over two columns, and on a phone as one story', () => {
    const paragraphs = ['One. '.repeat(120).trim(), 'Two.', 'Three.']
    const lead = { ...story, id: 'story-1', paragraphs, standfirst: '', forUs: '' }
    const { html } = renderPaper({ ...paper, news: { lead, second: null, stories: [], also: [] } }, { marks: true })
    const [, left, right] = html.match(/<td class="col"[^>]*>([\s\S]*?)<\/td><td class="col"[^>]*>([\s\S]*?)<\/td>/)!
    const count = (part: string) => part.match(/ne\./g)?.length ?? 0
    expect(count(left) + count(right)).toBe(120)
    expect(Math.abs(count(left) - count(right))).toBeLessThan(30)
    expect(right).toContain('Three.')
    // Where an article that isn't in the paper yet goes, for the screen only
    expect(html.indexOf('<tr data-front>')).toBeLessThan(html.indexOf('data-article="story-1"'))
    expect(renderPaper({ ...paper, news: { lead, second: null, stories: [], also: [] } }).html).not.toContain('data-front')
  })

  it('lists every project under way, also without a date', () => {
    const { html } = renderPaper({ ...paper, work: { moved: [], waiting: [], dated: [{ name: 'Oven', url: story.url, due: '2027-01-15', done: 50 }], undated: [{ name: 'Flour', url: story.url, due: null, done: 4 }] } })
    expect(html).toMatch(/Oven[\s\S]*Jan 15[\s\S]*50%[\s\S]*Flour[\s\S]*No date[\s\S]*4%/)
  })

  it('leaves out what there is none of, and says what is missing', () => {
    const { html, subject } = renderPaper({ ...paper, notes: [], name: 'The Daily', news: { lead: null, second: null, stories: [], also: [] }, ticker: null, work: null, missing: ['The news is missing today.'] })
    expect(subject).toBe('The Daily: Thursday, December 31, 2026')
    expect(html).toContain('The news is missing today.')
    expect(html).not.toMatch(/The numbers|Waiting for you|Project dates|Linear|calls and emails|Inside &lt;/)
  })
})
