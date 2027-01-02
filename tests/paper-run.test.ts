import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getStreams, printPicture, store, access, sendPaper, sendNotice, writeNews, readWork, readTicker, writeNotes, loadNotes, readProjects, generateText } = vi.hoisted(() => ({
  getStreams: vi.fn(),
  printPicture: vi.fn(),
  store: new Map<string, string>(),
  access: vi.fn(),
  sendPaper: vi.fn(),
  sendNotice: vi.fn(),
  writeNews: vi.fn(),
  readWork: vi.fn(),
  readTicker: vi.fn(),
  writeNotes: vi.fn(),
  loadNotes: vi.fn(),
  readProjects: vi.fn(),
  generateText: vi.fn(),
}))

/** The settings table, in memory */
vi.mock('@/lib/db', async () => {
  const { PgDialect } = await vi.importActual<typeof import('drizzle-orm/pg-core')>('drizzle-orm/pg-core')
  /** Follows the condition as written, so a wrong one fails here too */
  const mayChange = (where: SQL, value: string) => {
    const { sql, params: [cutOff, held] } = new PgDialect().sqlToQuery(where)
    const older = '"settings"."value" < $1'
    if (sql !== older && sql !== `(${older} or "settings"."value" = $2)`) throw new Error(`Not understood: ${sql}`)
    return value < String(cutOff) || value === held
  }
  const params = (where: SQL) => new PgDialect().sqlToQuery(where).params.map(String)
  return {
    db: {
      select: () => ({ from: () => ({ where: async (where: SQL) => params(where).filter((k) => store.has(k)).map((key) => ({ value: store.get(key) })) }) }),
      insert: () => ({
        values: ({ key, value }: { key: string; value: string }) => ({
          onConflictDoUpdate: ({ setWhere }: { setWhere?: SQL }) => {
            const changed = !store.has(key) || !setWhere || mayChange(setWhere, store.get(key)!)
            if (changed) store.set(key, value)
            return Object.assign(Promise.resolve(), { returning: async () => (changed ? [{ key }] : []) })
          },
        }),
      }),
      update: () => ({
        set: ({ value }: { value: string }) => ({
          where: (where: SQL) => ({
            returning: async () => {
              const { sql, params: [key, start] } = new PgDialect().sqlToQuery(where)
              if (sql !== '("settings"."key" = $1 and "settings"."value" like $2)') throw new Error(`Not understood: ${sql}`)
              if (!store.get(String(key))?.startsWith(String(start).slice(0, -1))) return []
              store.set(String(key), value)
              return [{ key }]
            },
          }),
        }),
      }),
      delete: () => ({ where: async (where: SQL) => params(where).forEach((k) => store.delete(k)) }),
    },
  }
})
vi.mock('@/lib/secrets', () => ({
  SecretsNotConfiguredError: class extends Error {},
  getSecretSetting: async (key: string) => store.get(key) ?? null,
  setSecretSetting: async (key: string, value: string) => void store.set(key, value),
  deleteSecretSetting: async (key: string) => void store.delete(key),
}))
vi.mock('@/lib/auth', () => ({ getAccess: access }))
vi.mock('@/lib/admins', () => ({ contentAdmins: async () => ['Rae@acme.example', 'ana@acme.example'] }))
vi.mock('@/lib/email', () => ({ sendPaper, sendNotice }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))
vi.mock('@/lib/stream-config', () => ({ getStreams }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/paper/news', () => ({ loadNews: async () => [], writeNews, printPicture }))
vi.mock('@/lib/paper/notes', async (real) => ({ ...(await real<object>()), loadNotes, writeNotes }))
vi.mock('@/lib/paper/work', () => ({ readWork, readProjects }))
vi.mock('@/lib/paper/ticker', async (real) => ({ ...(await real<object>()), readTicker }))

import { NextRequest } from 'next/server'
import { GET } from '@/app/api/cron/paper/route'
import { POST } from '@/app/api/settings/paper/route'
import { sectionsOf, step, toPaper, versionOf, type Group } from '@/lib/paper/issue'
import { makePaper, sendDuePaper } from '@/lib/paper/make'
import { PaperOptionsSchema } from '@/lib/paper/options'
import { renderPaper } from '@/lib/paper/render'
import { dayState, getIssue, getSource, getTold, saveIssue, saveOptions, saveSource } from '@/lib/paper/store'
import { TickerError } from '@/lib/paper/ticker'

const ORIGIN = 'https://distill.example'
const MORNING = new Date('2026-12-31T05:20:00Z')
const options = PaperOptionsSchema.parse({ on: true, name: 'The Daily', readers: ['ana@acme.example', 'ben@acme.example'], timeZone: 'Europe/London' })
const lead = { headline: 'Rates rose', standfirst: '', paragraphs: ['They did.'], forUs: '', url: 'https://news.example/1', publication: 'News', stream: null, picture: { png: Buffer.from('dots'), alt: 'A', credit: 'B', size: 'lead', from: { photo: 'https://img.example/1.jpg' } } }
const news = { lead, second: null, stories: [], also: [] }

const story = (n: number) => ({ ...lead, headline: `Story ${n}`, url: `https://news.example/${n}`, stream: 'tech', picture: { ...lead.picture, size: 'story', png: Buffer.from('story') } })
const full = { lead, second: story(2), stories: [story(3), story(4)], also: [{ text: 'A short one.', url: 'https://news.example/5', publication: 'News', stream: null }] }

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  store.clear()
  await saveOptions(options)
  writeNews.mockResolvedValue(news)
  sendNotice.mockImplementation(async (to: string[]) => ({ sent: true, recipients: to }))
  printPicture.mockImplementation(async (from: object, size: string) => ({ png: Buffer.from(size), alt: 'A', credit: 'B', size, from }))
  readWork.mockResolvedValue(null)
  loadNotes.mockResolvedValue([])
  writeNotes.mockResolvedValue([])
  getStreams.mockResolvedValue([])
  sendPaper.mockImplementation(async (_paper, _name, to: string[]) => ({ sent: true, recipients: to }))
  access.mockResolvedValue({ email: 'ana@acme.example', role: 'accountAdmin' })
})

describe('the daily run', () => {
  it('makes the paper early and has it delivered at the chosen hour, once', async () => {
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ recipients: options.readers })
    const [paper, name, to, when] = sendPaper.mock.calls[0]
    expect([paper.subject, name, to]).toEqual(['The Daily: Rates rose', 'The Daily', options.readers])
    expect(when).toEqual({ at: new Date('2026-12-31T07:00:00Z'), once: '2026-12-31' })
    expect(await getTold()).toEqual(['https://news.example/1'])
    // Nobody can change what they have
    expect((await post({ action: 'out', id: 'story-1', out: true, version: versionOf((await getIssue())!) })).status).toBe(409)

    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'already sent' })
    expect(sendPaper).toHaveBeenCalledTimes(1)
  })

  it('does nothing while it is off, without readers, or on a day without a paper', async () => {
    expect(await sendDuePaper(ORIGIN, { now: new Date('2027-01-02T05:20:00Z') })).toMatchObject({ skipped: 'not today' })
    await saveOptions({ ...options, readers: [] })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    await saveOptions({ ...options, on: false })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    store.set('daily_paper', '{"on": true, "readers": ["not an address"]}')
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    expect(writeNews).not.toHaveBeenCalled()
  })

  const AGAIN = new Date('2026-12-31T05:50:00Z')

  it('sends the next day too', async () => {
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })).toMatchObject({ sent: true })
  })

  it('puts right in the second run what the first could not, without a word', async () => {
    sendPaper.mockResolvedValueOnce({ sent: false, recipients: [], error: 'Resend is down' })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ sent: false, error: 'Resend is down' })
    expect(await getTold()).toEqual([])
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ sent: true })
    expect(sendNotice).not.toHaveBeenCalled()
  })

  it('says so when the second run fails too, and covers that day in the next paper', async () => {
    await sendDuePaper(ORIGIN, { now: new Date('2026-12-30T05:20:00Z') })
    sendPaper.mockResolvedValue({ sent: false, recipients: [], error: 'Resend is down' })
    await sendDuePaper(ORIGIN, { now: MORNING })
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(sendNotice.mock.calls).toEqual([[options.readers, expect.objectContaining({ subject: 'No paper today' })]])
    sendPaper.mockResolvedValue({ sent: true, recipients: options.readers })
    await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })
    expect(readWork.mock.lastCall![0]).toMatchObject({ from: new Date('2026-12-30T04:00:00Z'), to: new Date('2027-01-01T04:00:00Z'), span: 2 })
  })

  it('tries again for one reader who was refused, and then says who has none', async () => {
    const partly = { sent: true, recipients: ['ana@acme.example'], error: 'ben@acme.example: refused' }
    sendPaper.mockResolvedValue(partly)
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(sendNotice).not.toHaveBeenCalled()
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(sendPaper.mock.calls.map((c) => c[3].once)).toEqual(['2026-12-31', '2026-12-31'])
    expect(sendNotice).toHaveBeenCalledWith(options.readers, expect.objectContaining({ lines: expect.arrayContaining(['ben@acme.example: refused']) }))
    expect(await sendDuePaper(ORIGIN, { now: AGAIN })).toMatchObject({ skipped: 'already sent' })
  })

  it('gives the others the paper the first ones have, not a new one', async () => {
    sendPaper.mockResolvedValueOnce({ sent: true, recipients: ['ana@acme.example'], error: 'ben@acme.example: refused' })
    await sendDuePaper(ORIGIN, { now: MORNING })
    writeNews.mockResolvedValue({ ...news, lead: { ...lead, headline: 'Another one' } })
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ sent: true })
    expect(sendPaper.mock.calls.map((c) => [c[0].subject, c[2]])).toEqual([
      ['The Daily: Rates rose', options.readers],
      ['The Daily: Rates rose', ['ben@acme.example']],
    ])
    expect(await getIssue()).toMatchObject({ got: options.readers, partly: false })
  })

  it('never lets a day that went out go out again after the next one failed', async () => {
    await sendDuePaper(ORIGIN, { now: new Date('2026-12-30T05:20:00Z') })
    writeNews.mockRejectedValue(new Error('down'))
    await sendDuePaper(ORIGIN, { now: MORNING })
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(await dayState('2026-12-30')).toBe('done')
    expect(await dayState('2026-12-31')).toBe('open')
  })

  it('gives up in time to say so when the AI never answers', async () => {
    vi.useFakeTimers({ now: MORNING })
    writeNews.mockReturnValue(new Promise(() => {}))
    const run = sendDuePaper(ORIGIN, { now: MORNING, last: true })
    await vi.advanceTimersByTimeAsync(230_000)
    expect(await run).toMatchObject({ sent: false, error: 'Making it took too long.' })
    expect(sendNotice).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('takes over from a run that was cut off, but not from one that is still going', async () => {
    store.set('daily_paper_sent', `2026-12-31 ${MORNING.toISOString()}`)
    expect(await sendDuePaper(ORIGIN, { now: new Date('2026-12-31T05:25:00Z') })).toMatchObject({ skipped: 'already sent' })
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ sent: true })
  })
})

describe('making a paper', () => {
  const edition = { day: '2026-12-31', from: new Date('2026-12-30T04:00:00Z'), to: new Date('2026-12-31T04:00:00Z'), span: 1 }
  it('goes on without a part that fails, and says so in the paper', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    readTicker.mockRejectedValue(new Error('secret detail'))
    readWork.mockRejectedValue(new Error('Linear answered 500'))
    const { html } = renderPaper(toPaper(await makePaper(edition)))
    expect(html).toContain('Rates rose')
    expect(html).toContain('The figures are missing today')
    expect(html).toContain('The work is missing today')
    expect(html).not.toContain('secret detail')
  })
  it('keeps the last one, with its pictures', async () => {
    await makePaper(edition, MORNING)
    expect(await getIssue()).toMatchObject({ edition: { day: '2026-12-31' }, madeAt: MORNING.toISOString(), reports: [{ id: 'story-1', picture: { png: Buffer.from('dots') } }] })
  })
  it('counts up only when one was sent', async () => {
    const number = async () => renderPaper(toPaper((await getIssue())!)).html.match(/>Issue (\d+)<\/td>/)?.[1]
    await makePaper(edition, MORNING)
    await makePaper(edition, MORNING)
    expect(await number()).toBe('1')
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect([sendPaper.mock.calls[0][0].html.includes('>Issue 1</td>'), await number()]).toEqual([true, '1'])
    await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })
    expect(await number()).toBe('2')
  })

  it('goes on from a paper that was sent before they were counted', async () => {
    store.set('daily_paper_covered', '2026-12-30T04:00:00Z')
    expect((await makePaper(edition, MORNING)).number).toBe(2)
  })

  it('has none to show from before papers were kept in parts', async () => {
    store.set('daily_paper_last', '{"subject":"x","html":"<p>","pictures":[],"day":"2026-12-31","madeAt":"x","urls":[]}')
    expect(await getIssue()).toBeNull()
  })
  it('draws the line of the graph, names the sections, and keeps both', async () => {
    getStreams.mockResolvedValueOnce([{ id: 'tech', label: 'Technology' }])
    await saveSource('https://app.example.com/totals', 'key')
    readTicker.mockResolvedValue({ source: 'app', figures: [{ label: 'A', value: 1 }], chart: { title: 'Spend', days: [{ day: '2026-12-29', value: 1 }, { day: '2026-12-30', value: 2 }] }, lines: [] })
    await makePaper(edition)
    const paper = toPaper((await getIssue())!)
    expect([paper.subjectOf('tech'), paper.subjectOf('gone'), paper.subjectOf(null)]).toEqual(['Technology', 'Other news', 'Other news'])
    expect(renderPaper(paper).pictures[0]).toMatchObject({ id: 'graph', png: paper.line })
    expect(paper.line!.subarray(1, 4).toString()).toBe('PNG')
  })
  it('prints the first picture wide, also when the AI chose no lead', async () => {
    writeNews.mockResolvedValue({ ...full, lead: null })
    await makePaper(edition)
    expect((await getIssue())!.reports.map((r) => r.picture?.size)).toEqual(['lead', 'story', 'story'])
  })
  it('refuses to print an empty one', async () => {
    writeNews.mockResolvedValue({ ...news, lead: null })
    await expect(makePaper(edition)).rejects.toThrow('nothing to print')
  })
})

const notes = [1, 2].map((n) => ({ input: `in-${n}`, headline: `Rae asks ${n}`, text: 'For more.', from: 'Email from Rae, Dec 30', url: '' }))

describe('what people told the team', () => {
  it('is changed or left out like an article, goes out that way, and is not told again', async () => {
    writeNotes.mockResolvedValue(notes)
    const made = await makePaper({ day: '2026-12-31', from: new Date('2026-12-30T04:00:00Z'), to: new Date('2026-12-31T04:00:00Z'), span: 1 }, MORNING)
    expect((await post({ action: 'note', version: versionOf(made), id: 'note-1', headline: ' Rae  wants more ', text: 'By May.' })).status).toBe(200)
    expect((await post({ action: 'note', version: versionOf((await getIssue())!), id: 'note-9', headline: 'X', text: '' })).status).toBe(409)
    expect((await post({ action: 'out', version: versionOf((await getIssue())!), id: 'note-2', out: true })).status).toBe(200)
    expect(toPaper((await getIssue())!).notes).toEqual([{ ...notes[0], id: 'note-1', headline: 'Rae wants more', text: 'By May.' }])
    await post({ action: 'send', version: versionOf((await getIssue())!), to: options.readers })
    expect(sendPaper.mock.calls[0][0].html).toContain('Rae wants more')
    expect(sendPaper.mock.calls[0][0].html).not.toContain('Rae asks 2')
    expect(await getTold()).toEqual(expect.arrayContaining(['note:in-1', 'note:in-2', 'https://news.example/1']))
    await makePaper({ day: '2027-01-01', from: new Date('2026-12-31T04:00:00Z'), to: new Date('2027-01-01T04:00:00Z'), span: 1 }, new Date('2027-01-01T05:00:00Z'))
    expect(loadNotes.mock.calls.at(-1)).toEqual([new Date('2026-12-31T03:00:00Z'), expect.arrayContaining(['note:in-1', 'note:in-2']), 'Europe/London'])
  })

  it('makes a paper of its own, and says so when it could not be written', async () => {
    const edition = { day: '2026-12-31', from: new Date('2026-12-30T04:00:00Z'), to: new Date('2026-12-31T04:00:00Z'), span: 1 }
    writeNews.mockResolvedValue({ lead: null, second: null, stories: [], also: [] })
    writeNotes.mockResolvedValue(notes)
    expect(renderPaper(toPaper(await makePaper(edition, MORNING))).html).toContain('Inside Acme')
    writeNews.mockResolvedValue(news)
    writeNotes.mockRejectedValue(new Error('down'))
    expect((await makePaper(edition, MORNING)).missing).toEqual([expect.stringContaining('calls and emails is missing')])
  })

  it('still opens a paper from before there were any', async () => {
    const made = await makePaper({ day: '2026-12-31', from: new Date('2026-12-30T04:00:00Z'), to: new Date('2026-12-31T04:00:00Z'), span: 1 }, MORNING)
    const { notes: none, ...old } = made
    expect(none).toEqual([])
    await saveIssue(old)
    expect(renderPaper(toPaper((await getIssue())!)).html).not.toContain('Inside Acme')
    expect((await post({ action: 'note', version: versionOf(old), id: 'note-1', headline: 'X', text: '' })).status).toBe(409)
  })
})

describe('where the figures come from', () => {
  it('never gives the key for one server to another', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    await saveSource('https://app.example.com/other')
    expect(await getSource()).toEqual({ address: 'https://app.example.com/other', key: 'key' })
    await saveSource('https://evil.example.org/totals')
    expect(await getSource()).toEqual({ address: 'https://evil.example.org/totals', key: null })
  })
  it('forgets both when it is removed', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    await saveSource('')
    expect(await getSource()).toBeNull()
    expect(store.has('api_key_paper_figures')).toBe(false)
  })
})

const post = (body: object) => POST(new NextRequest(`${ORIGIN}/api/settings/paper`, { method: 'POST', body: JSON.stringify(body) }))

describe('the settings address', () => {
  it.each([[null], [{ email: 'x@acme.example', role: 'viewer' }], [{ email: 'x@acme.example', role: 'member' }]])('is for Content Admins', async (who) => {
    access.mockResolvedValue(who)
    for (const body of [{ action: 'make', version: null }, { action: 'save', options }, { action: 'test', to: ['a@acme.example'] }]) expect((await post(body)).status).toBe(403)
  })
  it('lets only an Account Admin change where the figures come from', async () => {
    access.mockResolvedValue({ email: 'c@acme.example', role: 'contentAdmin' })
    expect((await post({ action: 'figures', address: 'https://app.example.com', key: 'k' })).status).toBe(403)
    expect((await post({ action: 'save', options })).status).toBe(200)
  })
  it.each(['http://app.example.com', 'https://localhost/x', 'https://192.168.1.4', 'nonsense'])('refuses %s for the figures', async (address) => {
    expect((await post({ action: 'figures', address })).status).toBe(422)
    expect(readTicker).not.toHaveBeenCalled()
  })
  it('says at once when the figures do not work', async () => {
    readTicker.mockRejectedValue(new TickerError("app.example.com didn't accept the key."))
    const res = await post({ action: 'figures', address: 'https://app.example.com', key: 'wrong' })
    expect([res.status, await res.json()]).toEqual([502, { error: "Saved, but app.example.com didn't accept the key." }])
  })
  it('refuses to turn it on for nobody', async () => {
    expect((await post({ action: 'save', options: { ...options, readers: [] } })).status).toBe(422)
  })
  it('sends a test of the last one only to who was named', async () => {
    expect((await post({ action: 'test', to: ['me@acme.example'] })).status).toBe(409)
    await post({ action: 'make', version: null })
    expect(sendPaper).not.toHaveBeenCalled()
    expect((await post({ action: 'test', to: ['me@acme.example'] })).status).toBe(200)
    expect(sendPaper.mock.calls[0].slice(1)).toEqual(['The Daily', ['me@acme.example']])
  })
})

const edit = { headline: 'New words', standfirst: 'Under it', text: 'One.\n\nTwo\nlines.', forUs: 'Check it.', plain: false }

describe('changing a paper before it goes out', () => {
  let version = ''
  const now = async () => (version = versionOf((await getIssue())!))
  const act = async (body: object) => {
    const res = await post({ version, to: options.readers, ...body })
    await now()
    return res
  }
  const order = async () => {
    const { news: n } = toPaper((await getIssue())!)
    return [n.lead, n.second, ...n.stories].map((r) => (r ? r.headline : null))
  }
  const html = async () => renderPaper(toPaper((await getIssue())!)).html

  beforeEach(async () => {
    writeNews.mockResolvedValue(full)
    await post({ action: 'make', version: null })
    await now()
  })

  it('takes new words, as text only', async () => {
    expect((await act({ action: 'report', id: 'story-1', ...edit, headline: ' <b>New</b>\n words ', place: 'lead' })).status).toBe(200)
    const { reports, edits, by } = (await getIssue())!
    expect(reports[0]).toMatchObject({ headline: '<b>New</b> words', paragraphs: ['One.', 'Two\nlines.'], rich: true, forUs: 'Check it.' })
    expect([edits, by]).toEqual([1, 'ana@acme.example'])
    expect(await html()).toContain('&lt;b&gt;New&lt;/b&gt; words')
    expect((await act({ action: 'brief', id: 'brief-1', text: 'Shorter.' })).status).toBe(200)
    expect(await html()).toContain('Shorter.')
  })

  it('keeps the formatting of a story, and the words of one that was only moved', async () => {
    await act({ action: 'report', id: 'story-2', ...edit, text: 'To do:\n\n1. Book\n2. **Print**', place: 'front' })
    expect(await html()).toMatch(/<ol [^>]*><li [^>]*>Book<\/li><li [^>]*><strong>Print<\/strong>/)
    const was = (await getIssue())!.reports.find((r) => r.id === 'story-3')!
    await act({ action: 'report', id: 'story-3', ...edit, text: was.paragraphs.join('\n\n'), place: 'lead' })
    const is = (await getIssue())!.reports.find((r) => r.id === 'story-3')!
    expect([is.paragraphs, is.rich]).toEqual([was.paragraphs, undefined])
  })

  it('lays the page out again when one is left out, and puts it back where it was', async () => {
    await act({ action: 'out', id: 'story-1', out: true })
    expect(await order()).toEqual(['Story 2', 'Story 3', 'Story 4'])
    expect(await html()).not.toContain('Rates rose')
    // It leads now, so its picture is printed wide
    expect(printPicture.mock.calls).toEqual([[{ photo: 'https://img.example/1.jpg' }, 'lead', 'News']])
    await act({ action: 'out', id: 'brief-1', out: true })
    expect(await html()).not.toContain('A short one.')
    await act({ action: 'out', id: 'story-1', out: false })
    expect(await order()).toEqual(['Rates rose', 'Story 2', 'Story 3', 'Story 4'])
  })

  it('moves one to the front, and the others down', async () => {
    await act({ action: 'report', id: 'story-4', ...edit, headline: 'Story 4', place: 'lead' })
    expect(await order()).toEqual(['Story 4', 'Rates rose', 'Story 2', 'Story 3'])
    expect((await getIssue())!.reports.map((r) => r.picture?.size)).toEqual(['lead', 'story', 'story', 'story'])
    // Already inside, so it stays where it is
    await act({ action: 'report', id: 'story-3', ...edit, headline: 'Story 3', place: 'in tech' })
    expect(await order()).toEqual(['Story 4', 'Rates rose', 'Story 2', 'Story 3'])
    await act({ action: 'report', id: 'story-4', ...edit, headline: 'Story 4', place: 'in tech' })
    expect(await order()).toEqual(['Rates rose', 'Story 2', 'Story 3', 'Story 4'])
  })

  const move = (id: string, place: string, before: string | null = null) => act({ action: 'move', id, place, before })

  it('moves one in front of another, and into another section', async () => {
    await move('story-4', 'in tech', 'story-3')
    expect(await order()).toEqual(['Rates rose', 'Story 2', 'Story 4', 'Story 3'])
    await move('story-4', 'in tech')
    expect(await order()).toEqual(['Rates rose', 'Story 2', 'Story 3', 'Story 4'])
    // The brief's section is there too. The story takes its name.
    expect(sectionsOf((await getIssue())!)).toEqual(['in tech', 'in '])
    await move('story-3', 'in ')
    const { reports } = (await getIssue())!
    expect(reports.map((r) => [r.id, r.stream])).toEqual([['story-1', null], ['story-2', 'tech'], ['story-4', 'tech'], ['story-3', null]])
    expect((await move('story-3', 'in nowhere')).status).toBe(409)
    expect((await move('story-9', 'lead')).status).toBe(409)
  })

  it('leaves the sections where they are when one comes down from the front', async () => {
    await move('story-3', 'in ')
    await move('story-4', 'in tech')
    expect(sectionsOf((await getIssue())!)).toEqual(['in tech', 'in '])
    // Rates rose has no subject, so it belongs in the second one
    await move('story-4', 'lead')
    await move('story-4', 'in tech')
    await act({ action: 'add', headline: 'One', standfirst: '', text: '', place: 'lead' })
    await act({ action: 'add', headline: 'Two', standfirst: '', text: '', place: 'lead' })
    expect(await order()).toEqual(['Two', 'One', 'Story 2', 'Story 4', 'Rates rose', 'Story 3'])
  })

  it('keeps a story inside when the one it was put in front of moves up to the front', async () => {
    await move('story-1', 'in tech', 'story-3')
    expect(await order()).toEqual(['Story 2', 'Story 3', 'Rates rose', 'Story 4'])
  })

  it('prints an article of our own, where it was put', async () => {
    const photo = 'a'.repeat(32)
    const own = { action: 'add', headline: 'Happy New Year', standfirst: 'From all of us', text: 'Thank you.\n\nOn to 2027.', place: 'lead', photo }
    expect((await act(own)).status).toBe(200)
    expect(await order()).toEqual(['Happy New Year', 'Rates rose', 'Story 2', 'Story 3', 'Story 4'])
    expect(printPicture.mock.calls).toContainEqual([{ own: photo }, 'lead', ''])
    const page = await html()
    expect(page).toContain('On to 2027.')
    expect(page).not.toContain('href=""')
    // A second one gets a name of its own
    await act({ ...own, headline: 'Another', text: '', place: 'in tech', photo: undefined })
    const { reports } = (await getIssue())!
    expect(new Set(reports.map((r) => r.id)).size).toBe(6)
    expect(reports.at(-1)).toMatchObject({ headline: 'Another', stream: 'tech', picture: null })
    expect((await act({ action: 'send' })).status).toBe(200)
    expect(sendPaper.mock.calls[0][0].subject).toBe('The Daily: Happy New Year')
    expect((await getTold()).every(Boolean)).toBe(true)
  })

  it('reads the project dates again, and keeps every other change', async () => {
    const project = (name: string) => ({ name, url: 'https://linear.app/p', due: '2027-02-01', done: 40 })
    const moved = [{ state: 'Done', finished: true, hidden: 0, lines: [{ text: 'Shipped the oven.', items: [] }] }]
    readWork.mockResolvedValue({ moved: [], waiting: [], dated: [project('Paused since')], undated: [] })
    await post({ action: 'make', version })
    await now()
    await act({ action: 'report', id: 'story-1', ...edit, place: 'lead' })
    await saveIssue({ ...(await getIssue())!, work: { ...(await getIssue())!.work!, moved } })
    await now()
    expect(await html()).toContain('Paused since')
    readProjects.mockResolvedValue({ dated: [project('Still going')], undated: [] })
    expect((await act({ action: 'projects' })).status).toBe(200)
    const page = await html()
    expect(page).toContain('Still going')
    expect(page).not.toContain('Paused since')
    expect(page).toContain('New words')
    expect(page).toContain('Shipped the oven.')

    // The same again leaves the paper on the screen as it is, and nobody is said to have changed it
    const same = version
    expect(await (await act({ action: 'projects' })).json()).toMatchObject({ changed: false })
    expect(version).toBe(same)

    readProjects.mockRejectedValue(new Error('down'))
    expect((await act({ action: 'projects' })).status).toBe(409)
    readProjects.mockResolvedValue(null)
    expect((await act({ action: 'projects' })).status).toBe(409)
    expect(await html()).toContain('Still going')
  })

  it('writes an article from notes without changing the paper', async () => {
    const before = version
    generateText.mockResolvedValue(JSON.stringify({ headline: 'x', standfirst: 'Come along', paragraphs: ['We are on stand 12.', 'Ask Rae.'] }))
    const seed = { action: 'write', headline: 'We are off', standfirst: '', notes: 'Stand 12. Ask Rae.', text: '', lead: true }
    const res = await act(seed)
    expect(await res.json()).toEqual({ headline: 'We are off', standfirst: 'Come along', text: 'We are on stand 12.\n\nAsk Rae.', check: [] })
    expect(version).toBe(before)
    expect((await act({ ...seed, notes: ' ' })).status).toBe(422)
    generateText.mockResolvedValue('Sorry')
    expect((await act(seed)).status).toBe(409)
    access.mockResolvedValue({ email: 'ana@acme.example', role: 'viewer' })
    generateText.mockClear()
    expect((await act(seed)).status).toBe(403)
    expect(generateText).not.toHaveBeenCalled()
  })

  it('takes another picture, and says so when it can not be printed', async () => {
    const photo = 'b'.repeat(32)
    await act({ action: 'report', id: 'story-2', ...edit, place: 'front', photo })
    expect((await getIssue())!.reports[1].picture).toMatchObject({ png: Buffer.from('story'), from: { own: photo } })
    printPicture.mockResolvedValue(null)
    const res = await act({ action: 'add', headline: 'New', standfirst: '', text: '', place: 'lead', photo })
    expect([res.status, (await res.json()).error]).toEqual([409, expect.stringContaining('can’t be printed')])
    expect((await getIssue())!.reports).toHaveLength(4)
    expect((await act({ action: 'add', headline: 'New', standfirst: '', text: '', place: 'lead', photo: '../../secret' })).status).toBe(422)
  })

  it('keeps the picture it has when the photo is gone, and prints none when asked', async () => {
    printPicture.mockResolvedValue(null)
    await act({ action: 'out', id: 'story-1', out: true })
    expect(toPaper((await getIssue())!).news.lead?.picture?.png).toEqual(Buffer.from('story'))
    await act({ action: 'report', id: 'story-2', ...edit, plain: true, place: 'lead' })
    expect(toPaper((await getIssue())!).news.lead?.picture).toBeNull()
  })

  it('refuses a change to a paper that is not the one on the screen, and to an article that is not in it', async () => {
    const old = version
    await act({ action: 'out', id: 'story-1', out: true })
    for (const body of [{ action: 'out', id: 'story-2', out: true }, { action: 'send', to: options.readers }, { action: 'make' }]) expect((await post({ ...body, version: old })).status).toBe(409)
    expect((await act({ action: 'out', id: 'story-9', out: true })).status).toBe(409)
    expect(sendPaper).not.toHaveBeenCalled()
  })

  it('does not write over what someone else did while a picture was printed', async () => {
    printPicture.mockImplementationOnce(async (from: object, size: string) => {
      const other = (await getIssue())!
      await saveIssue({ ...other, edits: 7 })
      return { png: Buffer.from(size), alt: 'A', credit: 'B', size, from }
    })
    expect((await act({ action: 'out', id: 'story-1', out: true })).status).toBe(409)
    expect(await getIssue()).toMatchObject({ edits: 7, out: [] })
  })

  it.each([{ headline: ' ' }, { headline: 'x'.repeat(201) }, { text: 'x'.repeat(8001) }, { place: 'back' }])('refuses %o', async (bad) => {
    expect((await act({ action: 'report', id: 'story-1', ...edit, place: 'lead', ...bad })).status).toBe(422)
  })

  it('is for Content Admins', async () => {
    access.mockResolvedValue({ email: 'x@acme.example', role: 'user' })
    for (const body of [{ action: 'send' }, { action: 'out', id: 'story-1', out: true }, { action: 'report', id: 'story-1', ...edit, place: 'lead' }, { action: 'add', ...edit, place: 'lead' }, { action: 'move', id: 'story-1', place: 'lead', before: null }]) expect((await act(body)).status).toBe(403)
  })

  it('sends the changed paper to every reader, once, and offers none of its news again', async () => {
    await act({ action: 'out', id: 'story-1', out: true })
    expect((await act({ action: 'send' })).status).toBe(200)
    const [paper, , to, { once }] = sendPaper.mock.calls[0]
    expect([paper.subject, to, once]).toEqual(['The Daily: Story 2', options.readers, (await getIssue())!.edition.day])
    expect(await getTold()).toContain('https://news.example/1')
    expect((await act({ action: 'send' })).status).toBe(409)
    expect((await act({ action: 'out', id: 'story-2', out: true })).status).toBe(409)
    expect((await act({ action: 'make' })).status).toBe(200)
    // Another one can be made to try things, but the day has had its paper
    expect((await act({ action: 'send' })).status).toBe(409)
    expect(sendPaper).toHaveBeenCalledTimes(1)
  })

  it('can be sent again when it did not reach everyone', async () => {
    sendPaper.mockResolvedValueOnce({ sent: true, recipients: ['ana@acme.example'], error: 'ben@acme.example: refused' })
    const res = await act({ action: 'send' })
    expect([res.status, (await res.json()).error]).toEqual([409, expect.stringContaining('ben@acme.example: refused')])
    // Those who have it can't get another version of it
    expect((await act({ action: 'out', id: 'story-2', out: true })).status).toBe(409)
    expect((await act({ action: 'send' })).status).toBe(409)
    expect((await act({ action: 'send', to: ['ben@acme.example'] })).status).toBe(200)
    expect(sendPaper.mock.calls.map((c) => [c[0].subject, c[2]])).toEqual([['The Daily: Rates rose', options.readers], ['The Daily: Rates rose', ['ben@acme.example']]])
    expect((await act({ action: 'send', to: [] })).status).toBe(409)
  })

  it('is open again when nobody got it', async () => {
    sendPaper.mockResolvedValueOnce({ sent: false, recipients: [], error: 'Resend is down' })
    expect((await act({ action: 'send' })).status).toBe(409)
    expect(await getTold()).toEqual([])
    expect((await act({ action: 'out', id: 'story-2', out: true })).status).toBe(200)
    expect((await act({ action: 'send' })).status).toBe(200)
  })

  it('takes no change while it is being sent', async () => {
    let during: Response | undefined
    let twice: Response | undefined
    sendPaper.mockImplementationOnce(async (_paper, _name, to: string[]) => {
      during = await post({ action: 'out', id: 'story-2', out: true, version: versionOf((await getIssue())!) })
      twice = await act({ action: 'send' })
      return { sent: true, recipients: to }
    })
    expect((await act({ action: 'send' })).status).toBe(200)
    expect([during!.status, twice!.status]).toEqual([409, 409])
    expect(sendPaper).toHaveBeenCalledTimes(1)
    expect(await getIssue()).toMatchObject({ out: [], got: options.readers, partly: false })
  })

  it('lets one of two changes at the same moment through, and says so to the other', async () => {
    const both = await Promise.all([post({ action: 'brief', id: 'brief-1', text: 'One.', version }), post({ action: 'brief', id: 'brief-1', text: 'Two.', version })])
    expect(both.map((r) => r.status).sort()).toEqual([200, 409])
  })

  it('does not take the place of what someone changed while it was made', async () => {
    writeNews.mockImplementationOnce(async () => {
      await post({ action: 'brief', id: 'brief-1', text: 'Kept.', version })
      return full
    })
    expect((await post({ action: 'make', version })).status).toBe(409)
    expect((await getIssue())!.briefs[0].text).toBe('Kept.')
  })

  it('goes only to the readers the sender was asked about', async () => {
    await saveOptions({ ...options, readers: [...options.readers, 'new@acme.example'] })
    expect((await act({ action: 'send' })).status).toBe(409)
    expect(sendPaper).not.toHaveBeenCalled()
  })

  it('does not send a paper with nothing in it', async () => {
    for (const id of ['story-1', 'story-2', 'story-3', 'story-4', 'brief-1']) await act({ action: 'out', id, out: true })
    expect((await act({ action: 'send' })).status).toBe(409)
    expect(sendPaper).not.toHaveBeenCalled()
  })

  it('puts one back where it was, also when others moved', async () => {
    await act({ action: 'out', id: 'story-1', out: true })
    await act({ action: 'report', id: 'story-4', ...edit, headline: 'Story 4', place: 'lead' })
    await act({ action: 'out', id: 'story-1', out: false })
    expect(await order()).toEqual(['Rates rose', 'Story 4', 'Story 2', 'Story 3'])
  })
})

describe('a paper that waits for its reviewer', () => {
  const AGAIN = new Date('2026-12-31T05:30:00Z')
  beforeEach(() => saveOptions({ ...options, reviewer: 'rae@acme.example' }))
  const at = async (now: Date, body: object) => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    const res = await post({ version: versionOf((await getIssue())!), ...body })
    vi.useRealTimers()
    return res
  }
  const send = (now: Date) => at(now, { action: 'send', to: options.readers })

  it('is made again for its own day, also in the evening before', async () => {
    await saveOptions({ ...options, reviewer: 'rae@acme.example', timeZone: 'America/Los_Angeles' })
    await sendDuePaper(ORIGIN, { now: MORNING })
    const { edition } = (await getIssue())!
    expect(edition.day).toBe('2026-12-31')
    // Ten in the evening of the 30th there
    expect((await at(new Date('2026-12-31T06:00:00Z'), { action: 'make' })).status).toBe(200)
    expect((await getIssue())!.edition).toEqual(edition)
    expect((await send(new Date('2026-12-31T06:10:00Z'))).status).toBe(200)
    expect(await dayState('2026-12-31')).toBe('done')
  })

  it('never sends an older day than the last', async () => {
    await makePaper({ day: '2026-12-30', from: new Date('2026-12-29T04:00:00Z'), to: new Date('2026-12-30T04:00:00Z'), span: 1 }, MORNING)
    store.set('daily_paper_sent', '2026-12-31 held')
    expect(await dayState('2026-12-30')).toBe('done')
    expect((await send(MORNING)).status).toBe(409)
    expect(store.get('daily_paper_sent')).toBe('2026-12-31 held')
  })

  it('waits too when the reviewer could not be told the second time', async () => {
    sendNotice.mockResolvedValue({ sent: false, recipients: [], error: 'Resend is down' })
    expect(await sendDuePaper(ORIGIN, { now: MORNING, last: true })).toMatchObject({ held: true, error: 'Resend is down' })
    expect(await dayState('2026-12-31')).toBe('held')
  })

  it('takes only a reviewer who can open it', async () => {
    const save = async (reviewer: string) => (await post({ action: 'save', options: { ...options, reviewer } })).status
    expect([await save('rae@acme.example'), await save('ben@acme.example'), await save('')]).toEqual([200, 422, 200])
  })

  it('tells the reviewer and nobody else, and is not made twice', async () => {
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ sent: false, held: true })
    expect(sendNotice.mock.calls).toEqual([[['rae@acme.example'], expect.objectContaining({ subject: 'Ready to review: The Daily: Rates rose', link: `${ORIGIN}/dashboard/publish/paper` })]])
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ skipped: 'already sent' })
    // Not even once a claim of that age has run out
    expect(await sendDuePaper(ORIGIN, { now: new Date('2026-12-31T09:00:00Z'), last: true })).toMatchObject({ skipped: 'already sent' })
    expect(sendPaper).not.toHaveBeenCalled()
    expect(writeNews).toHaveBeenCalledTimes(1)
  })

  it('arrives at its hour when it is sent before, and at once when it is sent after', async () => {
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(await (await send(new Date('2026-12-31T06:10:00Z'))).json()).toMatchObject({ sent: options.readers, at: '2026-12-31T07:00:00.000Z' })
    expect(await dayState('2026-12-31')).toBe('done')
    await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })
    expect(await (await send(new Date('2027-01-01T09:00:00Z'))).json()).toMatchObject({ at: null })
  })

  it('is for today again once its own day has passed', async () => {
    await sendDuePaper(ORIGIN, { now: MORNING })
    vi.useFakeTimers({ now: new Date('2027-01-20T10:00:00Z'), toFake: ['Date'] })
    expect((await post({ action: 'make', version: versionOf((await getIssue())!) })).status).toBe(200)
    expect((await getIssue())!.edition.day).toBe('2027-01-20')
    vi.useRealTimers()
  })

  it('keeps waiting when sending fails, so the second run does not write over the changes', async () => {
    await sendDuePaper(ORIGIN, { now: MORNING })
    sendPaper.mockResolvedValueOnce({ sent: false, recipients: [], error: 'Resend is down' })
    expect((await send(new Date('2026-12-31T05:25:00Z'))).status).toBe(409)
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ skipped: 'already sent' })
    expect((await send(AGAIN)).status).toBe(200)
  })

  it('covers a day that nobody sent in the next paper', async () => {
    await sendDuePaper(ORIGIN, { now: new Date('2026-12-29T05:20:00Z') })
    await send(new Date('2026-12-29T06:00:00Z'))
    await sendDuePaper(ORIGIN, { now: new Date('2026-12-30T05:20:00Z') })
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(readWork.mock.lastCall![0]).toMatchObject({ from: new Date('2026-12-29T04:00:00Z'), span: 2 })
  })

  it('tries again when the reviewer could not be told, and tells only them of a problem', async () => {
    sendNotice.mockResolvedValueOnce({ sent: false, recipients: [], error: 'Resend is down' })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ error: 'Resend is down' })
    writeNews.mockRejectedValue(new Error('down'))
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(sendNotice.mock.lastCall).toEqual([['rae@acme.example'], expect.objectContaining({ subject: 'No paper today' })])
  })
})

it('steps up and down through the paper, from one section to the next', () => {
  const groups: Group[] = [{ place: 'lead', ids: ['a'] }, { place: 'front', ids: ['b'] }, { place: 'in x', ids: ['c', 'd', 'e'] }, { place: 'in y', ids: [] }]
  expect(step(groups, 'a', false)).toBeNull()
  expect(step(groups, 'a', true)).toEqual({ place: 'front', before: 'b' })
  expect(step(groups, 'b', true)).toEqual({ place: 'in x', before: 'c' })
  expect(step(groups, 'c', false)).toEqual({ place: 'front', before: null })
  expect(step(groups, 'c', true)).toEqual({ place: 'in x', before: 'e' })
  expect(step(groups, 'd', true)).toEqual({ place: 'in x', before: null })
  expect(step(groups, 'e', false)).toEqual({ place: 'in x', before: 'd' })
  expect(step(groups, 'e', true)).toEqual({ place: 'in y', before: null })
})

it('runs only for the scheduler', async () => {
  vi.stubEnv('CRON_SECRET', 'right')
  const get = (key: string) => GET(new NextRequest(`${ORIGIN}/api/cron/paper`, { headers: { authorization: `Bearer ${key}` } }))
  expect((await get('wrong')).status).toBe(401)
  expect(writeNews).not.toHaveBeenCalled()
  await saveOptions({ ...options, on: false })
  expect(await (await get('right')).json()).toMatchObject({ sent: false, skipped: 'off' })
  vi.unstubAllEnvs()
})
