import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'
import type { Newsletter } from '@/lib/overview'
import type { TopicIssue } from '@/lib/topic-issue'

type Run = { id: string; periodEnd?: Date; overview: { newsletter: Newsletter | null } | null }
const { state, writeNewsletter, writeTopicIssue, suggestTopics, readPicture, draw } = vi.hoisted(() => ({
  state: { settings: new Map<string, string>(), runs: [] as Run[], saved: new Map<string, object>() },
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
    if (text.includes('signoff')) return state.runs.flatMap((r) => (r.overview?.newsletter?.issue?.signoff ? [{ signoff: r.overview.newsletter.issue.signoff }] : [])).reverse()
    if (text.includes('jsonb_typeof')) return state.runs.filter((r) => r.overview?.newsletter).reverse()
    if (text.includes('"settings"')) return params(where).flatMap((key) => (state.settings.has(key) ? [{ key, value: state.settings.get(key) }] : []))
    return matching(where)
  }
  const chain = (found: unknown[]) => Object.assign(Promise.resolve(found), { orderBy: () => chain(found), limit: (n: number) => chain(structuredClone(found.slice(0, n))) })
  return {
    db: {
      select: () => ({ from: () => ({ where: (where: SQL) => chain(rows(where)), innerJoin: () => ({ where: async () => [{ email: 'admin@acme.example' }] }) }) }),
      insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void state.settings.set(key, value) }) }),
      delete: () => ({ where: async (where: SQL) => void state.settings.delete(params(where)[0]) }),
      update: () => ({
        set: ({ overview }: { overview: SQL | Run['overview'] }) => ({
          where: (where: SQL) => {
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
vi.mock('@/lib/page-store', () => ({ DRAFT: 'newsletter_draft', getPage: async () => ({ covers: '' }), getSavedIssue: async (id: string) => state.saved.get(id) ?? {}, saveIssue: async (id: string, next: object) => void state.saved.set(id, next) }))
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
  getEmailDesign: async () => ({ look: { color: '#4f46e5' }, newsletter: { every: 1, start: '', stories: 6, pictures: true } }),
  // As the real one: none while the topic hasn't been chosen
  buildLetters: async ({ id, overview }: Run) => {
    const newsletter = overview?.newsletter
    const issue = newsletter?.format === 'topic' ? newsletter.issue : undefined
    if (!newsletter || (newsletter.format === 'topic' && !issue)) return { newsletter: null }
    const { take = '' } = (state.saved.get(id) ?? {}) as { take?: string }
    return { newsletter: { subject: issue?.headline ?? newsletter.headline, html: `<p>${issue?.story ?? 'SURVEY'}${take}</p>` } }
  },
}))

import { addReaders, approveDraft, askForTopic, canRewriteLatest, changeTopicPicture, chooseFormat, findTopics, getReview, getStoryPictures, getWeek, loadIssue, prepareNewsletter, rewriteLatest, saveTake, saveTopicWords, startWeek, writeTopic } from '@/lib/newsletter'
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
  Object.assign(state, { settings: new Map(), runs: [], saved: new Map() })
  let clock = 0
  writeTopicIssue.mockReset().mockImplementation(async (topic: string) => ({ ...written({ topic, headline: topic, savedAt: `s${++clock}` }), signoff: undefined, moment: '' }))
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
    expect(writeTopicIssue).toHaveBeenCalledWith('Why build?', expect.anything(), {}, ['m'], 0)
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
    expect(suggestTopics.mock.calls[0][2]).toEqual({ turnedDown: ['Old'], weeks: 1, points: 0 })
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
