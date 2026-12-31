import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'
import type { Newsletter } from '@/lib/overview'
import type { TopicIssue } from '@/lib/topic-issue'

type Run = { id: string; periodEnd?: Date; overview: { newsletter: Newsletter | null } | null }
const { state, writeNewsletter, writeTopicIssue, suggestTopics, readPicture, draw } = vi.hoisted(() => ({
  state: { settings: new Map<string, string>(), runs: [] as Run[], saved: new Map<string, object>(), failTake: false, set: {} as object },
  writeNewsletter: vi.fn(),
  writeTopicIssue: vi.fn(),
  suggestTopics: vi.fn(),
  readPicture: vi.fn(),
  draw: vi.fn(),
}))

/** Enough of the database, in memory, for one week's newsletter. The newest run comes last. */
vi.mock('@/lib/db', async () => {
  const { PgDialect } = await vi.importActual<typeof import('drizzle-orm/pg-core')>('drizzle-orm/pg-core')
  const dialect = new PgDialect()
  const params = (query: SQL) => dialect.sqlToQuery(query).params.map(String)
  const matching = (where: SQL) => {
    const asked = params(where)
    if (dialect.sqlToQuery(where).sql.includes('is null')) return state.runs.filter((r) => asked[0] === r.id && !r.overview?.newsletter?.issue)
    return state.runs.filter((r) => asked[0] === r.id && (asked.length < 2 || r.overview?.newsletter?.issue?.savedAt === asked[1]))
  }
  const rows = (where: SQL) => {
    const text = dialect.sqlToQuery(where).sql
    if (text.includes('series}')) return state.runs.flatMap((r) => (r.overview?.newsletter?.format === 'topic' && r.overview.newsletter.issue?.series ? [{ series: r.overview.newsletter.issue.series }] : [])).reverse()
    if (text.includes('signoff')) return state.runs.flatMap((r) => (r.overview?.newsletter?.issue?.signoff ? [{ signoff: r.overview.newsletter.issue.signoff }] : [])).reverse()
    if (text.includes('jsonb_typeof')) return state.runs.filter((r) => r.overview?.newsletter).reverse()
    if (text.includes('left(')) return [...state.settings].filter(([key]) => key.startsWith(params(where)[1])).map(([key, value]) => ({ key, value }))
    if (text.includes('"settings"')) return params(where).flatMap((key) => (state.settings.has(key) ? [{ key, value: state.settings.get(key) }] : []))
    return matching(where)
  }
  const chain = (found: unknown[]) => Object.assign(Promise.resolve(found), { orderBy: () => chain(found), limit: (n: number) => chain(structuredClone(found.slice(0, n))) })
  return {
    db: {
      select: () => ({ from: () => ({ where: (where: SQL) => chain(rows(where)), innerJoin: () => ({ where: async () => [{ email: 'admin@acme.example' }] }) }) }),
      insert: () => ({ values: ({ key, value }: { key: string; value: string }) => {
        const put = async () => void state.settings.set(key, value)
        const add = async () => (state.settings.has(key) ? [] : (await put(), [{ key }]))
        return { then: (...done: Parameters<Promise<void>['then']>) => put().then(...done), onConflictDoUpdate: put, onConflictDoNothing: () => ({ returning: add }) }
      } }),
      delete: () => ({ where: async (where: SQL) => {
        const [key, was = state.settings.get(params(where)[0])] = params(where)
        if (state.settings.get(key) === was) state.settings.delete(key)
      } }),
      update: () => ({
        set: ({ overview, value }: { overview: SQL | Run['overview']; value?: string }) => ({
          where: (where: SQL) => {
            if (value !== undefined) {
              const [key, was] = params(where)
              const same = state.settings.get(key) === was
              if (same) state.settings.set(key, value)
              return { returning: async () => (same ? [{ key }] : []) }
            }
            const found = matching(where)
            for (const run of found) {
              if (overview && 'newsletter' in overview) run.overview = overview
              else if (!dialect.sqlToQuery(overview as SQL).sql.includes('||')) run.overview!.newsletter = JSON.parse(params(overview as SQL).at(-1)!)
              else Object.assign(run.overview!.newsletter!, JSON.parse(params(overview as SQL).at(-1)!))
            }
            return Object.assign(Promise.resolve(), { returning: async () => found.map(({ id }) => ({ id })) })
          },
        }),
      }),
    },
  }
})
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'news@acme.example' }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }), publicAbout: () => 'Acme' }))
vi.mock('@/lib/issues', () => ({ publishIssue: vi.fn(), followBroadcast: vi.fn(), rebuildPage: vi.fn() }))
vi.mock('@/lib/page-store', () => ({ DRAFT: 'newsletter_draft', forgetPage: async () => {}, getPage: async () => ({ covers: '' }), getSavedIssue: async (id: string) => state.saved.get(id) ?? {}, saveIssue: async (id: string, next: object) => {
  if (state.failTake) throw new Error('down')
  state.saved.set(id, next)
} }))
vi.mock('@/lib/people', () => ({ getPerson: async (id: string) => ({ id, name: 'Ana', photo: null }), renamePerson: vi.fn() }))
vi.mock('@/lib/overview', () => ({ writeNewsletter, withEarlier: (overview: object) => overview }))
vi.mock('@/lib/earlier-news', () => ({ earlierNews: async () => null }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({}) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/strategy-settings', () => ({ getStrategy: async () => '' }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/product-picture', () => ({ readPicture }))
vi.mock('@/lib/topic-writer', () => ({ TopicError: class TopicError extends Error {}, writeTopicIssue, suggestTopics, draw, loadArticles: async (_days: number, { ids }: { ids: string[] }) => ids.map((id) => ({ id, title: `Title ${id}`, label: 'a.example', url: 'https://a.example' })) }))
vi.mock('@/lib/weekly-email', () => ({
  pageOf: async () => null,
  getEmailDesign: async () => ({ look: { color: '#4f46e5' }, newsletter: { every: 1, start: '', stories: 6, pictures: true, choices: 1, series: [], format: 'topic', ...state.set } }),
  // As the real one: none while the topic hasn't been chosen
  buildLetters: async ({ id, overview }: Run) => {
    const newsletter = overview?.newsletter
    const issue = newsletter?.format === 'topic' ? newsletter.issue : undefined
    if (!newsletter || (newsletter.format === 'topic' && !issue)) return { newsletter: null }
    const { take = '' } = (state.saved.get(id) ?? {}) as { take?: string }
    return { newsletter: { subject: issue?.headline ?? newsletter.headline, html: `<p>${issue?.story ?? 'SURVEY'}${take}</p>` } }
  },
}))

import { addReaders, approveDraft, askForTopic, canRewriteLatest, changeTopicPicture, changeTopicSeries, chooseFormat, findTopics, getReview, getStoryPictures, getWeek, loadIssue, prepareNewsletter, rewriteLatest, saveTake, saveTopicWords, startWeek, writeTopic } from '@/lib/newsletter'
import { anotherTopic, deleteKept, fillChoices, listKept, seriesToWrite, swapIn, writeChoice } from '@/lib/kept-issues'
import { addKept, allKept } from '@/lib/kept-store'
import { dropNext, readNext } from '@/lib/next-store'
import type { Synthesis } from '@/lib/schema'
import { TopicError } from '@/lib/topic-writer'

const SITE = 'https://distill.example'
const words = { headline: 'Build it?', preview: '', intro: 'I', story: 'It took 7 days.', nearby: '', moment: '', links: '', signoff: 'Bye' }
const written = (patch: Partial<TopicIssue> = {}): TopicIssue => ({ ...words, topic: 'T', questions: [], market: ['m'], sources: [], check: ['7'], by: 'distill', writtenAt: 'w1', savedAt: 's1', ...patch })
const survey = (patch: Partial<Newsletter> = {}): Newsletter => ({ headline: 'Survey', intro: 'I', items: [{ title: 'One', what: 'w', why: '', market: [] }], also: [], ...patch })
const week = (id: string, patch?: Partial<Newsletter>) => {
  const run: Run = { id, periodEnd: new Date('2026-12-28T07:00:00Z'), overview: { newsletter: survey(patch) } }
  state.runs.push(run)
  return run as unknown as Synthesis
}
const issueOf = (id: string) => state.runs.find((r) => r.id === id)!.overview!.newsletter!.issue
const file = { ...words, headline: 'Loaded', topic: '', take: 'Mine', takeHeading: 'My take: look', photoAlt: '' }

let resend: ReturnType<typeof fakeResend>
const drafts = () => resend.state.broadcasts.map((b) => [b.subject, b.status])
const send = async () => approveDraft((await getReview()).draft!.version)

beforeEach(async () => {
  resend = fakeResend()
  Object.assign(state, { settings: new Map(), runs: [], saved: new Map(), failTake: false, set: {} })
  let clock = 0
  writeTopicIssue.mockReset().mockImplementation(async (topic: string) => ({ ...written({ topic, headline: topic, savedAt: `s${++clock}`, writtenAt: `2026-12-28T07:${10 + clock}` }), signoff: undefined, moment: '' }))
  suggestTopics.mockReset().mockResolvedValue([{ topic: 'New', why: 'w', market: ['m'] }])
  readPicture.mockReset().mockResolvedValue(Buffer.from('x'))
  draw.mockReset().mockResolvedValue({})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(init.body as string) : undefined)
    return new Response(JSON.stringify(json), { status })
  })
  await addReaders([{ email: 'reader@acme.example' }])
})

describe('a week that starts as a single topic', () => {
  it('asks the admins for a topic, with the ideas, and drafts nothing', async () => {
    const run = week('r1', { format: 'topic', topics: [{ topic: 'Why build?', why: 'w', market: ['m'] }] })
    expect(await askForTopic(run, SITE)).toEqual({ status: 'waiting' })
    expect(resend.state.emails).toHaveLength(1)
    expect(resend.state.emails[0]).toMatchObject({ to: 'admin@acme.example', subject: 'Choose the next newsletter topic', html: expect.stringContaining('Why build?') })
    expect(drafts()).toEqual([])
    expect((await getReview()).draft).toBeNull()
    expect(await getWeek()).toMatchObject({ format: 'topic', issue: null, behind: false, topics: [{ topic: 'Why build?', articles: [{ title: 'Title m' }] }] })
    await expect(rewriteLatest(SITE)).rejects.toThrow('Choose what this issue is about')
    expect(await canRewriteLatest()).toBe(false)
  })

  it('leaves a company alone that has never used the newsletter', async () => {
    state.settings.clear()
    expect(await askForTopic(week('r1', { format: 'topic' }), SITE)).toEqual({ status: 'off' })
    expect(resend.state.emails).toEqual([])
  })

  it('writes the issue that was chosen into the draft, and signs off as last time', async () => {
    week('r0', { format: 'topic', issue: written({ signoff: 'Thanks, Ana' }) })
    week('r1', { format: 'topic' })
    await writeTopic('Why build?', ['m'], SITE)
    expect(writeTopicIssue).toHaveBeenCalledWith('Why build?', expect.anything(), {}, ['m'], 0, undefined)
    expect(issueOf('r1')).toMatchObject({ topic: 'Why build?', signoff: 'Thanks, Ana' })
    expect(drafts()).toEqual([['Why build?', 'draft']])
    expect(resend.state.sent).toEqual([])
    // It has no stories to move about
    expect(await getStoryPictures(null)).toBeNull()
  })

  it('says why an issue could not be written', async () => {
    week('r1', { format: 'topic' })
    writeTopicIssue.mockRejectedValue(new TopicError('No article about that.'))
    await expect(writeTopic('Submarines', [], SITE)).rejects.toThrow('No article about that.')
    expect(issueOf('r1')).toBeUndefined()
  })

  it('never writes over what arrived while it was writing', async () => {
    week('r1', { format: 'topic' })
    writeTopicIssue.mockImplementation(async () => {
      await loadIssue(file, 'user-1', SITE)
      return written({ topic: 'Late' })
    })
    await expect(writeTopic('Late', [], SITE)).rejects.toThrow('changed after you opened')
    expect(issueOf('r1')!.headline).toBe('Loaded')
  })

  it('leaves a survey alone that was sent while it was writing', async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    writeTopicIssue.mockImplementation(async () => (await send(), written({ topic: 'Late' })))
    await expect(writeTopic('Late', [], SITE)).rejects.toThrow('already been sent')
    expect(state.runs[0].overview!.newsletter).toMatchObject({ format: 'survey' })
    expect(issueOf('r1')).toBeUndefined()
  })

  it('brings other ideas, not the same again', async () => {
    week('r1', { format: 'topic', topics: [{ topic: 'Old', why: 'w', market: ['m'] }] })
    await findTopics()
    expect(suggestTopics.mock.calls[0][2]).toEqual({ turnedDown: ['Old'], weeks: 1, points: 0, series: [] })
    expect((await getWeek())!.topics.map((t) => t.topic)).toEqual(['New'])
    suggestTopics.mockResolvedValue([])
    await expect(findTopics()).rejects.toThrow('Type a topic of your own')
  })
})

describe('changing the issue', () => {
  beforeEach(async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
  })

  it('switches format back and forth in the same draft, and loses nothing', async () => {
    await chooseFormat('survey', SITE)
    expect(drafts()).toEqual([['Survey', 'draft']])
    await chooseFormat('topic', SITE)
    expect(drafts()).toEqual([['First', 'draft']])
  })

  it("keeps a person's words, and forgets a warning about something they took out", async () => {
    await saveTopicWords({ ...words, moment: 'A play' }, 's1', SITE)
    expect(issueOf('r1')).toMatchObject({ moment: 'A play', check: ['7'] })
    await saveTopicWords({ ...words, moment: 'A play', story: 'It took a week.' }, issueOf('r1')!.savedAt, SITE)
    expect(issueOf('r1')!.check).toEqual([])
    expect(resend.state.broadcasts[0].html).toContain('It took a week.')
    // What they wrote about something else stands when it is written again
    await writeTopic('Second', [], SITE)
    expect(issueOf('r1')).toMatchObject({ topic: 'Second', moment: 'A play', signoff: 'Bye' })
  })

  it('keeps the issue when the survey is written again, also one that changed meanwhile', async () => {
    await chooseFormat('survey', SITE)
    writeNewsletter.mockImplementation(async () => {
      issueOf('r1')!.moment = 'Added meanwhile'
      return survey({ headline: 'Again' })
    })
    await rewriteLatest(SITE)
    expect(state.runs[0].overview!.newsletter).toMatchObject({ headline: 'Again', format: 'survey', issue: { headline: 'First', moment: 'Added meanwhile' } })
  })

  it('refuses changes to a version that is no longer there', async () => {
    await expect(saveTopicWords(words, 'older', SITE)).rejects.toThrow('changed after you opened')
    await expect(changeTopicPicture('remove', 'older', SITE)).rejects.toThrow('changed after you opened')
    expect(issueOf('r1')!.headline).toBe('First')
  })

  it('has one picture, drawn or added', async () => {
    const graphic = { kind: 'figure', figure: '7', label: 'days', icon: 'clock' }
    draw.mockResolvedValue({ graphic })
    await changeTopicPicture('draw', 's1', SITE)
    expect(issueOf('r1')).toMatchObject({ graphic })
    await changeTopicPicture({ photo: 'p', alt: 'A day' }, issueOf('r1')!.savedAt, SITE)
    expect(issueOf('r1')).toMatchObject({ photo: 'p', photoAlt: 'A day' })
    readPicture.mockResolvedValue(null)
    await expect(changeTopicPicture({ photo: 'gone', alt: '' }, issueOf('r1')!.savedAt, SITE)).rejects.toThrow("wasn't added")
    draw.mockResolvedValue({})
    await expect(changeTopicPicture('draw', issueOf('r1')!.savedAt, SITE)).rejects.toThrow('upload a picture instead')
  })

  it('never sends a draft that is behind the issue', async () => {
    issueOf('r1')!.savedAt = 'changed since'
    expect((await getWeek())!.behind).toBe(true)
    await expect(send()).rejects.toThrow('from before your latest changes')
    expect(resend.state.sent).toEqual([])
  })

  it('is settled once it is sent', async () => {
    await send()
    expect(resend.state.sent).toHaveLength(1)
    expect(await getWeek()).toBeNull()
    for (const change of [() => chooseFormat('survey', SITE), () => writeTopic('Late', [], SITE), () => saveTopicWords(words, 's1', SITE), () => findTopics()]) await expect(change()).rejects.toThrow('already been sent')
    expect(issueOf('r1')!.topic).toBe('First')
  })
})

describe('an issue from a file', () => {
  it("goes in this week's draft, with the take signed by whoever loaded it", async () => {
    week('r1', { format: 'topic' })
    expect(await loadIssue({ ...file, photo: 'p' }, 'user-1', SITE)).toBe('now')
    expect(drafts()).toEqual([['Loaded', 'draft']])
    expect(resend.state.broadcasts[0].html).toContain('Mine')
    expect(state.saved.get('r1')).toEqual({ take: 'Mine', takeHeading: 'My take: look', by: { id: 'user-1', name: 'Ana' } })
    expect(issueOf('r1')).toMatchObject({ by: 'person', topic: 'Loaded', photo: 'p', check: [] })
    // Someone's own words are theirs
    expect(await canRewriteLatest()).toBe(false)
    await expect(rewriteLatest(SITE)).rejects.toThrow('written outside Distill')
  })

  it("waits for Monday when this week's has gone out, and is used once", async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    await send()
    expect(await loadIssue(file, 'user-1', SITE)).toBe('next')
    expect((await readNext())!.issue.headline).toBe('Loaded')
    expect(drafts()).toEqual([['Survey', 'sent']])

    state.settings.set('last_edit_next', '{"at":"t"}')
    const monday = await startWeek(week('r2', { format: 'survey', topics: [{ topic: 'Idea', why: 'w', market: [] }] }))
    expect(monday.overview!.newsletter).toMatchObject({ format: 'topic', issue: { headline: 'Loaded' }, topics: [{ topic: 'Idea' }] })
    expect(state.saved.get('r2')).toMatchObject({ take: 'Mine', takeHeading: 'My take: look' })
    // Who changed it last goes with it
    expect([state.settings.get('last_edit_r2'), state.settings.has('last_edit_next')]).toEqual(['{"at":"t"}', false])
    expect(await readNext()).toBeNull()
  })

  it('is still used in a week when the newsletter could not be written', async () => {
    await loadIssue(file, 'user-1', SITE)
    const run = week('r1')
    state.runs[0].overview = { newsletter: null }
    expect((await startWeek({ ...run, overview: { newsletter: null } } as unknown as Synthesis)).overview!.newsletter).toMatchObject({ format: 'topic', issue: { headline: 'Loaded' } })
  })

  it('is used too when nothing could be written that week, and shows when Resend fails', async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    await send()
    await loadIssue(file, 'user-1', SITE)
    state.runs.push({ id: 'r2', overview: null })
    const run = await startWeek({ id: 'r2', overview: null } as Synthesis)
    expect(run.overview).toMatchObject({ bottomLine: '', newsletter: { format: 'topic', issue: { headline: 'Loaded' } } })

    resend.state.restricted = true
    expect(await prepareNewsletter(run, { subject: 'Loaded', html: '' }, SITE)).toMatchObject({ status: 'failed' })
    resend.state.restricted = false
    expect(await getWeek()).toMatchObject({ id: 'r2', issue: { headline: 'Loaded' } })
    // Nobody made a draft of it, and it still isn't lost a week later
    expect((await startWeek(week('r3', { format: 'topic' }))).overview!.newsletter!.issue!.headline).toBe('Loaded')
    expect(state.saved.get('r3')).toMatchObject({ take: 'Mine' })
  })

  it('can be taken out before Monday', async () => {
    await loadIssue(file, 'user-1', SITE)
    await dropNext()
    expect(await readNext()).toBeNull()
  })

  it('refuses pictures that were not saved', async () => {
    readPicture.mockResolvedValue(null)
    await expect(loadIssue({ ...file, photo: 'p' }, 'user-1', SITE)).rejects.toThrow("weren't added")
  })
})

describe('a new week', () => {
  beforeEach(async () => {
    week('r1', { format: 'topic' })
    await writeTopic('Unsent', [], SITE)
    await saveTake('My view', SITE, { id: 'user-1', name: 'Ana' }, 'My take: look')
  })

  it("takes over last week's issue when nobody sent it, with its take", async () => {
    const monday = await startWeek(week('r2', { format: 'topic' }))
    expect(monday.overview!.newsletter!.issue!.topic).toBe('Unsent')
    expect(state.saved.get('r2')).toMatchObject({ take: 'My view', takeHeading: 'My take: look' })
  })

  it('takes the page with it, so the same issue is never there twice', async () => {
    const take = state.saved.get('r1')!
    const page = { slug: 'unsent', headline: 'Unsent', at: '2026-12-29T07:00:00Z' }
    state.saved.set('r1', { ...take, page })
    await startWeek(week('r2', { format: 'topic' }))
    expect(state.saved.get('r2')).toMatchObject({ take: 'My view', page })
    expect(state.saved.get('r1')).not.toHaveProperty('page.slug')
  })

  it('leaves behind a page that only waits for its email', async () => {
    state.saved.set('r1', { ...state.saved.get('r1')!, page: { slug: 'unsent', at: '2026-12-29T07:00:00Z', scheduled: true } })
    await startWeek(week('r2', { format: 'topic' }))
    expect(state.saved.get('r2')).not.toHaveProperty('page.slug')
  })

  it('starts empty when it was sent, or when Resend cannot say', async () => {
    resend.state.restricted = true
    expect((await startWeek(week('r2', { format: 'topic' }))).overview!.newsletter!.issue).toBeUndefined()
    resend.state.restricted = false
    await send()
    expect((await startWeek(week('r3', { format: 'topic' }))).overview!.newsletter!.issue).toBeUndefined()
  })

  it('a synthesis run by hand does not take its place', async () => {
    week('by-hand', { format: 'topic' })
    expect((await getWeek())!.id).toBe('r1')
    await chooseFormat('survey', SITE)
    expect(state.runs[0].overview!.newsletter!.format).toBe('survey')
  })

  it('goes on to the newest week when someone asks for a topic there', async () => {
    await chooseFormat('survey', SITE)
    week('by-hand', { format: 'survey' })
    await chooseFormat('topic', SITE)
    expect(await getWeek()).toMatchObject({ id: 'by-hand', format: 'topic', issue: null })
  })
})

describe('whole issues to choose from', () => {
  const ana = { id: 'user-1', name: 'Ana' }
  const headlines = async () => (await allKept()).map(({ issue }) => issue.headline)

  it('swaps one into the draft, and back, each with its own words, take and last edit', async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
    await saveTopicWords({ ...words, headline: 'First, by hand' }, issueOf('r1')!.savedAt, SITE)
    await saveTake('About the first', SITE, ana, 'My take: one')
    state.settings.set('last_edit_r1', '"ana"')
    await writeChoice('Second', ['m'])
    expect(await listKept()).toMatchObject([{ headline: 'Second', topic: 'Second', points: 1 }])
    expect((await allKept())[0].issue.signoff).toBe('Bye')
    expect(drafts()).toEqual([['First, by hand', 'draft']])

    await swapIn((await listKept())[0].id, SITE)
    expect(drafts()).toEqual([['Second', 'draft']])
    expect(resend.state.broadcasts[0].html).not.toContain('About the first')
    expect(await allKept()).toMatchObject([{ issue: { headline: 'First, by hand' }, take: 'About the first', takeHeading: 'My take: one', by: ana }])
    const [{ id }] = await allKept()
    expect(state.settings.get(`last_edit_${id}`)).toBe('"ana"')
    expect(state.settings.get('last_edit_r1')).not.toBe('"ana"')

    await swapIn(id, SITE)
    expect(drafts()).toEqual([['First, by hand', 'draft']])
    expect(resend.state.broadcasts[0].html).toContain('About the first')
    expect(await headlines()).toEqual(['Second'])
    expect([state.settings.get('last_edit_r1'), state.settings.has(`last_edit_${id}`)]).toEqual(['"ana"', false])
    // Nothing was sent, and there is still one draft
    expect(resend.state.sent).toEqual([])
    await expect(swapIn(id, SITE)).rejects.toThrow("isn't here any more")
  })

  describe('in series', () => {
    const series = ['money', 'news', 'tech'].map((id) => ({ id, name: id, about: '', icon: 'coins', color: null }))
    beforeEach(() => void (state.set = { series, choices: 3 }))
    const order = async (drafted: boolean) => (await seriesToWrite(drafted)).map((s) => s.id)
    const idea = (topic: string, of?: string) => ({ topic, why: 'w', market: ['m'], ...(of ? { series: of } : {}) })

    it('writes one of each, the one that is due for the draft', async () => {
      week('r0', { format: 'topic', issue: written({ series: 'money' }) })
      week('r1', { format: 'topic', topics: [idea('T', 'tech'), idea('M', 'money'), idea('N', 'news'), idea('N2', 'news')] })
      state.settings.set('newsletter_segment_id', 'seg')
      writeTopicIssue.mockImplementation(async (topic: string, _known: unknown, _provider: unknown, _chosen: string[], _points: number, of?: { id: string }) => written({ headline: topic, topic, series: of?.id, savedAt: topic, writtenAt: topic }))
      const now = new Date(state.runs.at(-1)!.periodEnd!.getTime() + 60_000)
      const fill = () => fillChoices(SITE, now, false)
      expect([await fill(), await fill(), await fill(), await fill()].map((f) => f.status)).toEqual(['wrote', 'wrote', 'wrote', 'enough'])
      expect(issueOf('r1')).toMatchObject({ headline: 'N', series: 'news' })
      expect((await listKept()).map((k) => k.series).sort()).toEqual(['money', 'tech'])
    })

    it('knows whose turn it is, beside the issues there are', async () => {
      expect(await order(true)).toEqual(['money', 'news', 'tech'])
      week('r0', { format: 'topic', issue: written({ series: 'money' }) })
      // A survey went out in place of this one
      week('r1', { format: 'survey', issue: written({ series: 'news' }) })
      expect(await order(false)).toEqual(['news', 'tech', 'money'])
      await addKept({ issue: written({ series: 'news' }) })
      expect(await order(true)).toEqual(['tech', 'money', 'news'])
      // One from an earlier round doesn't take its turn away
      await addKept({ issue: written({ series: 'tech', writtenAt: '2026-12-14T07:20:00.000Z' }) })
      expect(await order(true)).toEqual(['tech', 'money', 'news'])
      expect(await order(false)).toEqual(['news', 'tech', 'money'])
      state.set = {}
      expect(await order(true)).toEqual([])
    })

    it('thinks of a theme for the series that was asked for', async () => {
      week('r1', { format: 'topic', topics: [idea('A', 'money'), idea('B', 'tech')] })
      expect(await anotherTopic('tech')).toMatchObject({ topic: 'B' })
      expect(suggestTopics).not.toHaveBeenCalled()
      suggestTopics.mockResolvedValueOnce([idea('C', 'news')])
      expect(await anotherTopic('news')).toMatchObject({ topic: 'C' })
      expect(suggestTopics.mock.lastCall![2]).toMatchObject({ series: [{ id: 'news' }], turnedDown: ['A', 'B'] })
      suggestTopics.mockResolvedValueOnce([])
      await expect(anotherTopic('news')).rejects.toThrow('in news')
    })

    it('stays in its series when it is written again', async () => {
      week('r1', { format: 'topic', issue: written({ series: 'money' }) })
      await rewriteLatest(SITE)
      expect(writeTopicIssue.mock.lastCall![5]).toMatchObject({ id: 'money' })
    })

    it('can move an issue to another one, or to none', async () => {
      week('r1', { format: 'topic', issue: written({ series: 'money' }) })
      await changeTopicSeries('tech', 's1', SITE)
      expect(issueOf('r1')!.series).toBe('tech')
      await expect(changeTopicSeries('news', 's1', SITE)).rejects.toThrow('changed after you opened')
      await expect(changeTopicSeries('gone', issueOf('r1')!.savedAt, SITE)).rejects.toThrow('taken out of Email settings')
      await changeTopicSeries(null, issueOf('r1')!.savedAt, SITE)
      expect(issueOf('r1')!.series).toBeUndefined()
      expect(resend.state.sent).toEqual([])
    })
  })

  it('swaps with the one that waits for its week when there is no draft to change', async () => {
    const first = await addKept({ issue: written({ headline: 'A' }) })
    await swapIn(first, SITE)
    expect(await readNext()).toEqual({ issue: written({ headline: 'A' }) })
    expect(await headlines()).toEqual([])
    const second = await addKept({ issue: written({ headline: 'B', savedAt: 's2' }), take: 'Mine', takeHeading: '', by: ana })
    await swapIn(second, SITE)
    expect(await readNext()).toMatchObject({ issue: { headline: 'B' }, take: 'Mine' })
    expect(await readNext()).not.toHaveProperty('id')
    expect(await headlines()).toEqual(['A'])
    // Its week takes the one that was picked
    expect((await startWeek(week('r1', { format: 'topic' }))).overview!.newsletter!.issue!.headline).toBe('B')
    expect(await headlines()).toEqual(['A'])
  })

  it('becomes the next one once this one has gone out', async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
    const id = await addKept({ issue: written({ headline: 'B', savedAt: 's9' }) })
    await send()
    await swapIn(id, SITE)
    expect(issueOf('r1')!.headline).toBe('First')
    expect((await readNext())!.issue.headline).toBe('B')
  })

  it('loses neither when it goes wrong half way', async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
    await saveTake('About the first', SITE, ana, '')
    const id = await addKept({ issue: written({ headline: 'B', savedAt: 's9' }) })
    state.failTake = true
    await expect(swapIn(id, SITE)).rejects.toThrow('down')
    expect(issueOf('r1')!.headline).toBe('First')
    expect(await headlines()).toEqual(['B'])
    expect(state.saved.get('r1')).toMatchObject({ take: 'About the first' })
  })

  it('sends nothing when an issue is swapped in while the list is read', async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
    const { version } = (await getReview()).draft!
    const plain = globalThis.fetch
    let swapped = false
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      // Its draft in Resend is still the old one, as it is half way through a swap
      if (!swapped && url.includes('contacts')) {
        swapped = true
        state.runs[0].overview!.newsletter!.issue = written({ headline: 'B', savedAt: 's9' })
      }
      return plain(url, init)
    })
    await expect(approveDraft(version)).rejects.toThrow('changed after you opened')
    expect([swapped, resend.state.sent]).toEqual([true, []])
  })

  it('keeps what was decided about the web page with the issue it was about', async () => {
    week('r1', { format: 'topic' })
    await writeTopic('First', [], SITE)
    const id = await addKept({ issue: written({ headline: 'B', savedAt: 's9' }) })
    state.saved.set('r1', { page: { headline: 'First', editedAt: 'x' } })
    await expect(swapIn(id, SITE)).rejects.toThrow('already on your web page')
    expect([issueOf('r1')!.headline, await headlines()]).toEqual(['First', ['B']])
    const web = { edited: { headline: 'First, corrected' }, off: true, slug: 'first' }
    state.saved.set('r1', web)
    await swapIn(id, SITE)
    expect(state.saved.get('r1')).not.toHaveProperty('edited')
    expect(state.saved.get('r1')).not.toHaveProperty('off')
    await swapIn((await listKept())[0].id, SITE)
    expect(state.saved.get('r1')).toMatchObject(web)
  })

  it('loses none when two are picked at once for a week that has not started', async () => {
    const ids = [await addKept({ issue: written({ headline: 'A' }) }), await addKept({ issue: written({ headline: 'B', savedAt: 's2' }) })]
    await Promise.allSettled(ids.map((id) => swapIn(id, SITE)))
    expect([(await readNext())!.issue.headline, ...(await headlines())].sort()).toEqual(['A', 'B'])
  })

  it('leaves a survey as it is, with the take on it', async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    await saveTake('On the news', SITE, ana, '')
    const id = await addKept({ issue: written({ headline: 'B' }), take: 'Mine', by: ana })
    await expect(swapIn(id, SITE)).rejects.toThrow('Choose Single topic first')
    await chooseFormat('topic', SITE)
    await expect(swapIn(id, SITE)).rejects.toThrow('Your take on the survey')
    expect(await headlines()).toEqual(['B'])
    expect(state.saved.get('r1')).toMatchObject({ take: 'On the news' })
  })

  it('finds a theme that none of them has', async () => {
    week('r1', { format: 'topic', topics: ['One', 'Two', 'Three'].map((topic) => ({ topic, why: 'w', market: ['m'] })) })
    await writeTopic('One', [], SITE)
    await addKept({ issue: written({ topic: ' two' }) })
    expect((await anotherTopic()).topic).toBe('Three')
    await addKept({ issue: written({ topic: 'Three' }) })
    expect((await anotherTopic()).topic).toBe('New')
    expect(suggestTopics.mock.calls[0][2]).toMatchObject({ turnedDown: expect.arrayContaining(['One', ' two', 'Three']) })
    suggestTopics.mockResolvedValue([{ topic: 'One', why: '', market: [] }])
    await expect(anotherTopic()).rejects.toThrow('Type a topic of your own')
  })

  it('deletes one, stops at ten, and says why one could not be written', async () => {
    writeTopicIssue.mockRejectedValueOnce(new TopicError('No article about that.'))
    await expect(writeChoice('Submarines', [])).rejects.toThrow('No article about that.')
    const ids = await Promise.all(Array.from({ length: 10 }, (_, i) => addKept({ issue: written({ headline: `${i}` }) })))
    await expect(writeChoice('More', [])).rejects.toThrow('10 issues waiting')
    await deleteKept(ids[0])
    await writeChoice('More', [])
    expect(await headlines()).toHaveLength(10)
  })

  describe('written after the weekly run', () => {
    const now = new Date('2026-12-28T07:10:00Z')
    const ideas = ['One', 'Two', 'Three'].map((topic) => ({ topic, why: 'w', market: ['m'] }))
    const mails = () => resend.state.emails.map(({ subject }) => subject)
    beforeEach(() => void (state.set = { choices: 3 }))

    it('writes one each time until there are enough, then says so once', async () => {
      await askForTopic(week('r1', { format: 'topic', topics: ideas }), SITE)
      expect(mails()).toEqual(['Distill is writing 3 newsletters to choose from'])
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 1 })
      expect(drafts()).toEqual([['One', 'draft']])
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 2 })
      expect(mails()).toHaveLength(1)
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 3 })
      expect(mails()[1]).toBe('3 newsletters to choose from')
      expect(resend.state.emails[1].html).toContain('3. Three')
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'enough', ready: 3 })
      expect(await fillChoices(SITE, now, true)).toEqual({ status: 'enough', ready: 3 })
      expect([drafts(), await headlines(), mails().length, resend.state.sent]).toEqual([[['One', 'draft']], ['Two', 'Three'], 2, []])
    })

    it('never writes about the same theme twice when two runs overlap', async () => {
      week('r1', { format: 'topic', topics: ideas })
      await writeTopic('One', [], SITE)
      let during: unknown
      writeTopicIssue.mockImplementationOnce(async (topic: string) => {
        during = [(await fillChoices(SITE, now, false)).status, (await anotherTopic()).topic]
        return written({ topic, headline: topic })
      })
      expect((await fillChoices(SITE, now, false)).status).toBe('wrote')
      expect(during).toEqual(['busy', 'Three'])
      // Let go of afterwards, also when it failed
      writeTopicIssue.mockRejectedValueOnce(new TopicError('No article.'))
      expect((await fillChoices(SITE, now, false)).status).toBe('failed')
      expect((await fillChoices(SITE, now, false)).status).toBe('wrote')
      expect((await headlines()).sort()).toEqual(['Three', 'Two'])
    })

    it('says so when the draft is still empty', async () => {
      week('r1', { format: 'topic', topics: ideas })
      for (const headline of ['A', 'B', 'C']) await addKept({ issue: written({ headline }) })
      expect(await fillChoices(SITE, now, true)).toMatchObject({ status: 'failed', error: 'No issue could be written for the draft.' })
      expect(resend.state.emails.at(-1)!.html).toContain('still empty')
      expect(resend.state.emails.at(-1)!.html).not.toContain('is in the draft')
    })

    it('thinks of topics first when the synthesis had none', async () => {
      week('r1', { format: 'topic' })
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 0 })
      expect(writeTopicIssue).not.toHaveBeenCalled()
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 1 })
      expect(issueOf('r1')!.topic).toBe('New')
    })

    const before = { writtenAt: '2026-12-14T07:20:00.000Z' }

    it('writes as many new ones, however many are left from before', async () => {
      week('r1', { format: 'topic', topics: ideas })
      for (const [i, headline] of ['A', 'B', 'C'].entries()) await addKept({ issue: written({ headline, writtenAt: `2026-12-14T07:2${i}:00.000Z` }) })
      for (const ready of [1, 2, 3]) expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready })
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'enough', ready: 3 })
      expect(issueOf('r1')!.topic).toBe('One')
      expect((await listKept()).map((k) => [k.headline, k.earlier])).toEqual([['A', true], ['B', true], ['C', true], ['Two', false], ['Three', false]])
      expect(mails()).toEqual(['3 newsletters to choose from'])
      expect(resend.state.emails[0].html).toContain('3 from earlier rounds are still there too')
    })

    it('writes as many new ones beside an issue that was prepared ahead', async () => {
      week('r1', { format: 'topic', topics: ideas, issue: written({ headline: 'Prepared', ...before }) })
      for (const ready of [1, 2, 3]) expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready })
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'enough', ready: 3 })
      expect([issueOf('r1')!.headline, await headlines()]).toEqual(['Prepared', ['One', 'Two', 'Three']])
      expect(mails()).toEqual(['4 newsletters to choose from'])
    })

    it('still has room for new ones when many are left', async () => {
      week('r1', { format: 'topic', topics: ideas })
      await writeTopic('One', [], SITE)
      for (let i = 0; i < 10; i++) await addKept({ issue: written({ headline: `${i}`, ...before }) })
      expect(await fillChoices(SITE, now, false)).toEqual({ status: 'wrote', ready: 2 })
    })

    it('tries again after a failure, and says how far it got at the end', async () => {
      await askForTopic(week('r1', { format: 'topic', topics: ideas }), SITE)
      await fillChoices(SITE, now, false)
      writeTopicIssue.mockRejectedValueOnce(new TopicError('No article.'))
      expect(await fillChoices(SITE, now, false)).toMatchObject({ status: 'failed', ready: 1, error: 'No article.' })
      expect(await fillChoices(SITE, now, true)).toMatchObject({ status: 'failed', ready: 1, error: 'Only 1 of 3 issues could be written.' })
      expect(mails().at(-1)).toBe('The next newsletter is ready to review')
      expect(writeTopicIssue).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['one is enough', { choices: 1 }, now],
      ['it starts as a survey', { choices: 3, format: 'survey' }, now],
      ['the week has no issue', { choices: 3, every: 2, start: '2027-01-04' }, now],
      ['the synthesis did not run', { choices: 3 }, new Date('2027-01-04T07:10:00Z')],
    ])('does nothing when %s', async (_, set, at) => {
      week('r1', { format: 'topic', topics: ideas })
      state.set = set
      expect(await fillChoices(SITE, at, false)).toEqual({ status: 'off', ready: 0 })
      expect(writeTopicIssue).not.toHaveBeenCalled()
    })

    it('does nothing once it has been sent, or changed to a survey', async () => {
      week('r1', { format: 'topic', topics: ideas })
      await writeTopic('One', [], SITE)
      await chooseFormat('survey', SITE)
      expect((await fillChoices(SITE, now, false)).status).toBe('off')
      await chooseFormat('topic', SITE)
      await send()
      expect((await fillChoices(SITE, now, false)).status).toBe('off')
    })
  })
})
