import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'
import type { Newsletter } from '@/lib/overview'
import type { TopicIssue } from '@/lib/topic-issue'

type Run = { id: string; createdAt: Date; periodEnd: Date; overview: { newsletter: Newsletter | null } | null }
const { state, writeNewsletter, writeTopicIssue, suggestTopics } = vi.hoisted(() => ({
  state: { settings: new Map<string, string>(), runs: [] as Run[], set: {} as object },
  writeNewsletter: vi.fn(),
  writeTopicIssue: vi.fn(),
  suggestTopics: vi.fn(),
}))

/** Enough of the database, in memory. The newest run comes last. */
vi.mock('@/lib/db', async () => {
  const { PgDialect } = await vi.importActual<typeof import('drizzle-orm/pg-core')>('drizzle-orm/pg-core')
  const dialect = new PgDialect()
  const read = (where: SQL) => {
    const { sql, params } = dialect.sqlToQuery(where)
    const given = params.map(String)
    return { sql, given }
  }
  const rows = (where: SQL): unknown[] => {
    const { sql, given } = read(where)
    if (sql.includes('"settings"')) {
      const prefix = sql.includes('left(') ? given.at(-1)! : null
      return [...state.settings].filter(([key]) => given.includes(key) || (prefix && key.startsWith(prefix))).map(([key, value]) => ({ key, value, at: new Date(0) }))
    }
    const newest = [...state.runs].reverse()
    const issue = (r: Run) => r.overview?.newsletter?.issue
    if (sql.includes('series}')) return newest.flatMap((r) => (r.overview?.newsletter?.format === 'topic' && issue(r)?.series ? [{ series: issue(r)!.series }] : []))
    if (sql.includes('signoff')) return newest.flatMap((r) => (issue(r)?.signoff ? [{ signoff: issue(r)!.signoff }] : []))
    if (sql.includes('jsonb_typeof')) return newest.filter((r) => r.overview?.newsletter)
    if (sql.includes("{newsletter,issue}")) return newest.filter((r) => r.overview?.newsletter?.format === 'topic' && issue(r))
    return state.runs.filter((r) => given[0] === r.id)
  }
  const chain = (found: unknown[]): object => Object.assign(Promise.resolve(structuredClone(found)), { orderBy: () => chain(found), limit: (n: number) => chain(found.slice(0, n)) })
  return {
    db: {
      select: () => ({ from: () => ({ where: (where: SQL) => chain(rows(where)), innerJoin: () => ({ where: async () => [{ email: 'admin@acme.example' }] }) }) }),
      insert: () => ({ values: ({ key, value }: { key: string; value: string }) => {
        const put = async () => void state.settings.set(key, value)
        const add = async () => (state.settings.has(key) ? [] : (await put(), [{ key }]))
        return { then: (...done: Parameters<Promise<void>['then']>) => put().then(...done), onConflictDoUpdate: put, onConflictDoNothing: () => ({ then: (...done: Parameters<Promise<unknown>['then']>) => add().then(...done), returning: add }) }
      } }),
      delete: () => ({ where: async (where: SQL) => {
        const [key, was = state.settings.get(key)] = read(where).given
        if (state.settings.get(key) === was) state.settings.delete(key)
      } }),
      update: () => ({
        set: ({ overview, value }: { overview: SQL; value?: string }) => ({
          where: (where: SQL) => {
            const { given } = read(where)
            if (value !== undefined) {
              const same = state.settings.get(given[0]) === given[1]
              if (same) state.settings.set(given[0], value)
              return { returning: async () => (same ? [{ key: given[0] }] : []) }
            }
            const change = read(overview)
            for (const run of state.runs.filter((r) => r.id === given[0])) {
              if (change.sql.includes('#-')) delete run.overview!.newsletter!.issue
              else if (change.sql.includes('||')) Object.assign(run.overview!.newsletter!, JSON.parse(change.given.at(-1)!))
              else run.overview!.newsletter = JSON.parse(change.given.at(-1)!)
            }
            return Promise.resolve()
          },
        }),
      }),
    },
  }
})
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'news@acme.example' }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }), publicAbout: () => 'Acme' }))
vi.mock('@/lib/issues', () => ({ publishIssue: vi.fn(), followBroadcast: vi.fn(), matchSent: vi.fn() }))
vi.mock('@/lib/people', () => ({ getPerson: async (id: string) => ({ id, name: 'Ana', photo: null }), renamePerson: vi.fn() }))
vi.mock('@/lib/overview', () => ({ writeNewsletter, withEarlier: (overview: object) => overview }))
vi.mock('@/lib/earlier-news', () => ({ earlierNews: async () => null }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({}) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/strategy-settings', () => ({ getStrategy: async () => '' }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/topic-writer', () => ({ TopicError: class TopicError extends Error {}, writeTopicIssue, suggestTopics, draw: vi.fn(), loadArticles: async (_days: number, { ids }: { ids: string[] }) => ids.map((id) => ({ id, title: `Title ${id}`, label: 'a.example', url: 'https://a.example' })) }))
vi.mock('@/lib/weekly-email', () => ({
  pageOf: async () => null,
  getEmailDesign: async () => ({ look: { color: '#4f46e5' }, newsletter: { every: 1, start: '', stories: 6, pictures: true, choices: 1, series: [], format: 'topic', ...state.set } }),
  // As the real one: none while the newsletter is to lead with an article
  buildLetters: async ({ overview }: Run) => {
    const newsletter = overview?.newsletter
    return { newsletter: !newsletter || newsletter.format === 'topic' ? null : { subject: newsletter.headline, html: '<p>SURVEY</p>' } }
  },
  buildArticleLetter: async (_article: object, issue: TopicIssue) => ({ subject: issue.headline, html: `<p>${issue.story}</p>` }),
}))

import { addArticle, allArticles, getArticle, leadArticle, saveLead } from '@/lib/article-store'
import { anotherTopic, askForArticle, fillChoices, seriesToWrite } from '@/lib/article-rounds'
import { approveArticle, canRewrite, chooseLead, chooseSurvey, rewrite, viewLead, writeArticle } from '@/lib/articles'
import { addReaders, approveDraft, chooseFormat, findTopics, getReview, getWeek, prepareNewsletter, topicIdeas } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { getSavedIssue, saveIssue } from '@/lib/page-store'
import type { Synthesis } from '@/lib/schema'
import { beingWritten } from '@/lib/writing-lock'
import { TopicError } from '@/lib/topic-writer'

const SITE = 'https://distill.example'
const words = { headline: 'Build it?', preview: '', intro: 'I', story: 'It took 7 days.', nearby: '', moment: '', links: '', signoff: 'Bye' }
const article = (patch: Partial<TopicIssue> = {}): TopicIssue => ({ ...words, topic: 'T', questions: [], market: ['m'], sources: [], check: ['7'], by: 'distill', writtenAt: 'w1', savedAt: 's1', ...patch })
const idea = (topic: string, series?: string) => ({ topic, why: 'w', market: ['m'], ...(series ? { series } : {}) })
const ideas = ['One', 'Two', 'Three'].map((topic) => idea(topic))
/** The morning after the weekly run, which began its round on this day */
const MONDAY = new Date('2026-12-28T07:00:00Z')
const now = new Date('2026-12-28T07:10:00Z')
const ROUND = '2026-12-28'
const week = (id: string, patch: Partial<Newsletter> = {}, at = MONDAY) => {
  const run: Run = { id, createdAt: at, periodEnd: at, overview: { newsletter: { headline: 'Survey', intro: 'I', items: [{ title: 'One', what: 'w', why: '', market: [] }], also: [], ...patch } } }
  state.runs.push(run)
  return run as unknown as Synthesis
}
const newsletterOf = (id: string) => state.runs.find((r) => r.id === id)!.overview!.newsletter!

let resend: ReturnType<typeof fakeResend>
const drafts = () => resend.state.broadcasts.map((b) => [b.subject, b.status])
const headlines = async () => (await allArticles()).map(({ issue }) => issue!.headline).sort()
const leads = async () => (await leadArticle())?.issue?.headline
const mails = () => resend.state.emails.map(({ subject }) => subject)
const sendLead = async () => {
  const { id, draft } = (await viewLead((await getReview()).listId))!
  await approveArticle(id, draft!.version)
}

beforeEach(async () => {
  resend = fakeResend()
  Object.assign(state, { settings: new Map(), runs: [], set: {} })
  let clock = 0
  writeNewsletter.mockReset()
  writeTopicIssue.mockReset().mockImplementation(async (topic: string, _known, _provider, _chosen, _points, kind?: { id: string }) => ({ ...article({ topic, headline: topic, savedAt: `s${++clock}`, ...(kind ? { series: kind.id } : {}) }), signoff: undefined, moment: '' }))
  suggestTopics.mockReset().mockResolvedValue([idea('New')])
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(init.body as string) : undefined)
    return new Response(JSON.stringify(json), { status })
  })
  vi.useFakeTimers({ now, toFake: ['Date'] })
  await addReaders([{ email: 'reader@acme.example' }])
  return () => vi.useRealTimers()
})

describe('the articles that Distill writes on a Monday', () => {
  beforeEach(() => void (state.set = { choices: 3 }))
  const fill = (last = false, at = now) => fillChoices(SITE, at, last)

  it('writes one each time until there are enough, then says so once', async () => {
    await askForArticle(week('r1', { format: 'topic', topics: ideas }), SITE)
    expect(mails()).toEqual(['Distill is writing 3 articles to choose from'])
    expect(await fill()).toEqual({ status: 'wrote', ready: 1 })
    // The first leads the newsletter until someone chooses another
    expect([await leads(), drafts()]).toEqual(['One', [['One', 'draft']]])
    expect(await fill()).toEqual({ status: 'wrote', ready: 2 })
    expect(mails()).toHaveLength(1)
    expect(await fill()).toEqual({ status: 'wrote', ready: 3 })
    expect(mails()[1]).toBe('3 new articles to choose from')
    expect(resend.state.emails[1].html).toContain('leads the next newsletter')
    expect(await fill()).toEqual({ status: 'enough', ready: 3 })
    expect(await fill(true)).toEqual({ status: 'enough', ready: 3 })
    expect([await headlines(), await leads(), drafts(), mails().length]).toEqual([['One', 'Three', 'Two'], 'One', [['One', 'draft']], 2])
    // Nothing is sent or published by itself
    expect([resend.state.sent, [...state.settings.keys()].filter((k) => k.startsWith('issue_'))]).toEqual([[], []])
  })

  it('leaves an article that was chosen already where it is, and adds as many new ones', async () => {
    const id = await addArticle({ issue: article({ headline: 'Prepared' }), createdAt: '2026-12-20T09:00:00Z' })
    await chooseLead(id, SITE)
    await askForArticle(week('r1', { format: 'topic', topics: ideas }), SITE)
    expect(mails()).toEqual(['Ready to review: Prepared'])
    for (const ready of [1, 2, 3]) expect(await fill()).toEqual({ status: 'wrote', ready })
    expect([await leads(), drafts()]).toEqual(['Prepared', [['Prepared', 'draft']]])
    expect(resend.state.emails.at(-1)!.html).toContain('Prepared')
    expect(await headlines()).toEqual(['One', 'Prepared', 'Three', 'Two'])
  })

  it('takes the place of an article whose email went out a round ago', async () => {
    const id = await addArticle({ issue: article({ headline: 'Before' }) })
    await chooseLead(id, SITE)
    vi.setSystemTime(new Date('2026-12-15T14:00:00Z'))
    await sendLead()
    vi.setSystemTime(now)
    week('r1', { format: 'topic', topics: ideas })
    await fill()
    expect(await leads()).toBe('One')
  })

  it("doesn't start another newsletter when this round's has gone out or is scheduled", async () => {
    week('r1', { format: 'topic', topics: ideas })
    const id = await addArticle({ issue: article({ headline: 'Early' }) })
    await chooseLead(id, SITE)
    await sendLead()
    expect(await fill()).toEqual({ status: 'wrote', ready: 1 })
    expect([await leads(), drafts()]).toEqual(['Early', [['Early', 'sent']]])
  })

  it('leaves the newsletter to a survey that someone chose meanwhile, also once that went out', async () => {
    state.set = { choices: 3 }
    week('r1', { format: 'topic', topics: ideas })
    await fillChoices(SITE, now, false)
    await chooseSurvey(SITE)
    await fillChoices(SITE, now, false)
    expect([await leads(), drafts()]).toEqual([undefined, [['Survey', 'draft']]])
    await approveDraft((await getReview()).draft!.version)
    await fillChoices(SITE, now, false)
    expect([await leads(), drafts(), (await allArticles()).length]).toEqual([undefined, [['Survey', 'sent']], 3])
  })

  it('leaves the article that leads when Resend cannot say how its email stands', async () => {
    state.set = { choices: 3 }
    week('r1', { format: 'topic', topics: ideas })
    await chooseLead(await addArticle({ issue: article({ headline: 'Chosen' }) }), SITE)
    resend.state.restricted = true
    expect(await fillChoices(SITE, now, false)).toMatchObject({ status: 'wrote', ready: 1 })
    expect(await leads()).toBe('Chosen')
  })

  it('holds the theme of one that a person asked for while it is written', async () => {
    let held: string | null = null
    writeTopicIssue.mockImplementationOnce(async () => {
      held = await beingWritten()
      return article()
    })
    await writeArticle(null, { topic: 'Mine' }, SITE)
    expect([held, await beingWritten()]).toEqual(['Mine', null])
  })

  it('counts those of this round only, however many there are', async () => {
    week('r1', { format: 'topic', topics: ideas })
    for (let i = 0; i < 10; i++) await addArticle({ issue: article({ headline: `${i}` }), round: '2026-12-14' })
    await addArticle({ issue: article({ headline: 'By hand' }) })
    expect(await fill()).toEqual({ status: 'wrote', ready: 1 })
  })

  it('never writes about the same theme twice when two runs overlap', async () => {
    week('r1', { format: 'topic', topics: ideas })
    await writeArticle(null, { topic: 'One' }, SITE)
    let during: unknown
    writeTopicIssue.mockImplementationOnce(async (topic: string) => {
      during = [(await fill()).status, (await anotherTopic()).topic]
      return article({ topic, headline: topic })
    })
    expect((await fill()).status).toBe('wrote')
    expect(during).toEqual(['busy', 'Three'])
    // Let go of afterwards, also when it failed
    writeTopicIssue.mockRejectedValueOnce(new TopicError('No article.'))
    expect((await fill()).status).toBe('failed')
    expect((await fill()).status).toBe('wrote')
    expect(await headlines()).toEqual(['One', 'Three', 'Two'])
  })

  it('tries again after a failure, and says how far it got at the end', async () => {
    await askForArticle(week('r1', { format: 'topic', topics: ideas }), SITE)
    await fill()
    writeTopicIssue.mockRejectedValueOnce(new TopicError('No article.'))
    expect(await fill()).toMatchObject({ status: 'failed', ready: 1, error: 'No article.' })
    expect(await fill(true)).toMatchObject({ status: 'failed', ready: 1, error: 'Only 1 of 3 articles could be written.' })
    expect(mails().at(-1)).toBe('A new article is ready to read')
    expect(writeTopicIssue).toHaveBeenCalledTimes(2)
  })

  it('asks for help when none could be written', async () => {
    week('r1', { format: 'topic', topics: ideas })
    expect(await fill(true)).toMatchObject({ status: 'failed', ready: 0 })
    expect(resend.state.emails.at(-1)).toMatchObject({ subject: 'The newsletter needs your help', html: expect.stringContaining('None leads the next newsletter yet') })
  })

  it('thinks of topics first when the synthesis had none', async () => {
    week('r1', { format: 'topic' })
    expect(await fill()).toEqual({ status: 'wrote', ready: 0 })
    expect(writeTopicIssue).not.toHaveBeenCalled()
    expect(await fill()).toEqual({ status: 'wrote', ready: 1 })
    expect(await headlines()).toEqual(['New'])
  })

  it.each([
    ['one is enough', { choices: 1 }, now],
    ['newsletters start as a survey', { choices: 3, format: 'survey' }, now],
    ['the week has no newsletter', { choices: 3, every: 2, start: '2027-01-04' }, now],
    ['the synthesis did not run', { choices: 3 }, new Date('2027-01-04T07:10:00Z')],
  ])('does nothing when %s', async (_, set, at) => {
    week('r1', { format: 'topic', topics: ideas })
    state.set = set
    expect(await fill(false, at)).toEqual({ status: 'off', ready: 0 })
    expect(writeTopicIssue).not.toHaveBeenCalled()
  })

  it('leaves a company alone that has never used the newsletter', async () => {
    state.settings.clear()
    const run = week('r1', { format: 'topic', topics: ideas })
    expect([await askForArticle(run, SITE), (await fill()).status]).toEqual([{ status: 'off' }, 'off'])
    expect(resend.state.emails).toEqual([])
  })

  describe('in series', () => {
    beforeEach(() => void (state.set = { series: ['money', 'news', 'tech'].map((id) => ({ id, name: id, about: '', icon: 'coins', color: null })), choices: 3 }))
    const order = async () => (await seriesToWrite()).map((s) => s.id)
    const OLD = '2026-12-01T09:00:00Z'

    it('writes one of each, the one that is due first', async () => {
      await addArticle({ issue: article({ series: 'money', topic: 'Before' }), createdAt: OLD, sentAt: OLD })
      week('r1', { format: 'topic', topics: [idea('T', 'tech'), idea('M', 'money'), idea('N', 'news'), idea('N2', 'news')] })
      for (const status of ['wrote', 'wrote', 'wrote', 'enough']) expect((await fill()).status).toBe(status)
      expect(await leads()).toBe('N')
      expect((await allArticles()).filter((a) => a.round === ROUND).map((a) => a.issue!.series).sort()).toEqual(['money', 'news', 'tech'])
    })

    it('knows whose turn it is from what readers had, and from what this round has', async () => {
      week('r0', { format: 'topic', issue: article({ series: 'tech' }) }, new Date('2026-11-30T07:00:00Z'))
      week('r1', { format: 'topic' })
      expect(await order()).toEqual(['money', 'news', 'tech'])
      // Published without an email
      const id = await addArticle({ issue: article({ series: 'money' }), createdAt: OLD })
      await saveIssue(id, { page: { slug: 'a', at: OLD } as never })
      expect(await order()).toEqual(['news', 'tech', 'money'])
      // Left from before, and never read by anyone
      await addArticle({ issue: article({ series: 'news' }), createdAt: OLD })
      expect(await order()).toEqual(['news', 'tech', 'money'])
      await addArticle({ issue: article({ series: 'news' }) })
      expect(await order()).toEqual(['tech', 'money', 'news'])
      state.set = {}
      expect(await order()).toEqual([])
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
      const id = await addArticle({ issue: article({ series: 'money' }) })
      await chooseLead(id, SITE)
      await rewrite(SITE)
      expect(writeTopicIssue.mock.lastCall![5]).toMatchObject({ id: 'money' })
    })
  })
})

describe('ideas for an article', () => {
  it('asks the admins to pick one when Distill writes none by itself', async () => {
    const run = week('r1', { format: 'topic', topics: [idea('Why build?')] })
    expect(await askForArticle(run, SITE)).toEqual({ status: 'waiting' })
    expect(resend.state.emails).toMatchObject([{ to: 'admin@acme.example', subject: 'Choose the next article', html: expect.stringContaining('Why build?') }])
    expect([drafts(), await headlines()]).toEqual([[], []])
    expect(await topicIdeas()).toMatchObject([{ topic: 'Why build?', articles: [{ title: 'Title m' }] }])
  })

  it('brings others, not the same again', async () => {
    week('r1', { format: 'topic', topics: [idea('Old')] })
    await findTopics()
    expect(suggestTopics.mock.calls[0][2]).toEqual({ turnedDown: ['Old'], weeks: 1, points: 0, series: [] })
    expect((await topicIdeas()).map((t) => t.topic)).toEqual(['New'])
    suggestTopics.mockResolvedValue([])
    await expect(findTopics()).rejects.toThrow('Type a topic of your own')
  })

  it('can be had before there is any synthesis', async () => {
    expect(await topicIdeas()).toEqual([])
    expect(await anotherTopic()).toMatchObject({ topic: 'New' })
    const id = await writeArticle(null, { topic: 'New' }, SITE)
    expect((await getArticle(id))!.issue).toMatchObject({ headline: 'New', signoff: '' })
  })
})

describe('a survey in place of an article', () => {
  it('takes over from the article and back, and loses neither', async () => {
    week('r1', { format: 'topic' })
    const id = await addArticle({ issue: article({ headline: 'First' }) })
    await chooseLead(id, SITE)
    await chooseSurvey(SITE)
    expect([drafts(), await leads()]).toEqual([[['Survey', 'draft']], undefined])
    await chooseLead(id, SITE)
    expect([drafts(), newsletterOf('r1').format]).toEqual([[['First', 'draft']], 'topic'])
    expect(await getWeek()).toMatchObject({ id: 'r1', format: 'topic', behind: false })
  })

  it('stays with the article when the survey has gone out', async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    await approveDraft((await getReview()).draft!.version)
    const id = await addArticle({ issue: article({ headline: 'First' }) })
    await chooseLead(id, SITE)
    await expect(chooseSurvey(SITE)).rejects.toThrow('already been sent')
    expect([await leads(), drafts()]).toEqual(['First', [['Survey', 'sent'], ['First', 'draft']]])
  })

  it('is written again without losing what was chosen meanwhile', async () => {
    week('r1', { format: 'survey', topics: ideas })
    await chooseFormat('survey', SITE)
    expect(await canRewrite()).toBe(true)
    writeNewsletter.mockImplementation(async () => ({ headline: 'Again', intro: 'I', items: [], also: [] }))
    expect(await rewrite(SITE)).toBeNull()
    expect(newsletterOf('r1')).toMatchObject({ headline: 'Again', format: 'survey', topics: ideas })
    expect(drafts()).toEqual([['Again', 'draft']])
  })

  it('is not replaced by a synthesis that someone ran by hand', async () => {
    week('r1')
    await chooseFormat('survey', SITE)
    week('by-hand', { format: 'topic' })
    expect((await getWeek())!.id).toBe('r1')
  })

  it('shows that week also when Resend cannot take its draft', async () => {
    const run = week('r1', { format: 'survey' })
    resend.state.restricted = true
    expect(await prepareNewsletter(run, { subject: 'Survey', html: '' }, SITE)).toMatchObject({ status: 'failed' })
    resend.state.restricted = false
    expect(await getWeek()).toMatchObject({ id: 'r1', format: 'survey' })
  })
})

describe('writing again in a new tone', () => {
  it("is only for what Distill wrote, and what hasn't gone out", async () => {
    const mine = await addArticle({ issue: article({ by: 'person' }) })
    await chooseLead(mine, SITE)
    expect(await canRewrite()).toBe(false)
    await expect(rewrite(SITE)).rejects.toThrow('written outside Distill')
    await chooseLead(await addArticle({ issue: article({ headline: 'Written', topic: 'Written' }) }), SITE)
    expect(await canRewrite()).toBe(true)
    await sendLead()
    expect(await canRewrite()).toBe(false)
    await expect(rewrite(SITE)).rejects.toThrow('already been sent')
  })
})

describe('issues from before articles had a place of their own', () => {
  const put = (key: string, value: unknown) => state.settings.set(key, JSON.stringify(value))
  const ana = { id: 'user-1', name: 'Ana' }
  const settle = async () => {
    await moveOldIssues()
    return [...state.settings.keys()].filter((k) => k === 'newsletter_next' || k.startsWith('kept_issue_'))
  }

  it('makes an article of the one that waited for its week, with its take, and has it lead', async () => {
    week('r1', { format: 'survey' })
    put('newsletter_next', { issue: article({ headline: 'Waiting', by: 'person' }), take: 'Mine', takeHeading: 'My view', by: ana })
    state.settings.set('last_edit_next', '{"at":"t"}')
    expect(await settle()).toEqual([])
    const [moved] = await allArticles()
    expect(moved.issue).toEqual(article({ headline: 'Waiting', by: 'person' }))
    expect(await getSavedIssue(moved.id)).toEqual({ take: 'Mine', takeHeading: 'My view', by: ana })
    expect([(await leadArticle())!.id, state.settings.get(`last_edit_${moved.id}`), state.settings.has('last_edit_next')]).toEqual([moved.id, '{"at":"t"}', false])
    // Nothing is made in Resend until someone opens or changes it
    expect([resend.state.sent, drafts()]).toEqual([[], []])
  })

  it('happens once, and a second try after a failure makes no second article', async () => {
    const next = { issue: article({ headline: 'Waiting' }), take: 'Mine', by: ana }
    put('newsletter_next', next)
    await settle()
    const [{ id }] = await allArticles()
    await saveIssue(id, { take: 'Changed since' })
    // As if it stopped before the old one was taken away
    state.settings.delete('articles_moved')
    put('newsletter_next', next)
    expect(await settle()).toEqual([])
    expect([(await allArticles()).length, await getSavedIssue(id)]).toEqual([1, { take: 'Changed since' }])
    put('newsletter_next', { issue: article({ headline: 'Late', writtenAt: 'w2' }) })
    expect(await settle()).toEqual(['newsletter_next'])
  })

  it('keeps those that were there to choose from, under the same address', async () => {
    put('newsletter_next', { issue: article({ headline: 'Waiting' }) })
    put('kept_issue_k1', { id: 'k1', keptAt: '2026-12-20T09:00:00Z', issue: article({ headline: 'Beside' }), take: 'Mine', by: ana, web: { off: true, slug: 'beside' } })
    expect(await settle()).toEqual([])
    expect(await getArticle('k1')).toMatchObject({ createdAt: '2026-12-20T09:00:00Z', issue: { headline: 'Beside' } })
    expect(await getSavedIssue('k1')).toEqual({ off: true, slug: 'beside', take: 'Mine', by: ana })
    expect(await leads()).toBe('Waiting')
  })

  it("takes a week's own article out of its synthesis, with its draft and its page", async () => {
    week('r1', { format: 'topic', issue: article({ headline: 'This week' }) })
    resend.state.broadcasts.push({ id: 'b1', status: 'draft', scheduled_at: null, sent_at: null, subject: 'This week', html: '', segment_id: 'x' })
    put('newsletter_draft', { broadcastId: 'b1', synthesisId: 'r1', stories: [] })
    const page = { slug: 'this-week', at: '2026-12-28T09:00:00Z', headline: 'This week' }
    put('issue_r1', { take: 'Mine', page })
    await settle()
    const [moved] = await allArticles()
    expect(moved).toMatchObject({ broadcastId: 'b1', issue: { headline: 'This week' } })
    expect([await getSavedIssue(moved.id), await getSavedIssue('r1')]).toEqual([{ take: 'Mine', page }, {}])
    expect([await leads(), newsletterOf('r1').issue, JSON.parse(state.settings.get('newsletter_draft')!)]).toEqual(['This week', undefined, { synthesisId: 'r1' }])
  })

  it('waits for one that is scheduled, since someone can still cancel and change it', async () => {
    week('r1', { format: 'topic', issue: article({ headline: 'This week' }) })
    const broadcast = { id: 'b1', status: 'scheduled', scheduled_at: '2026-12-29T14:00:00Z' as string | null, sent_at: null, subject: 'This week', html: '', segment_id: 'x' }
    resend.state.broadcasts.push(broadcast)
    put('newsletter_draft', { broadcastId: 'b1', synthesisId: 'r1', stories: [] })
    await settle()
    expect(await headlines()).toEqual([])
    Object.assign(resend.state.broadcasts.find((b) => b.id === 'b1')!, { status: 'draft', scheduled_at: null })
    await settle()
    expect([await headlines(), await leads()]).toEqual([['This week'], 'This week'])
  })

  it('makes what was corrected on the page part of the article', async () => {
    const topic = { story: 'Fixed story', nearby: '', moment: '', links: '', signoff: 'Bye', takeHeading: 'View' }
    const copy = { slug: 'x', at: '2026-12-20T09:00:00Z', headline: 'Fixed', intro: 'I', take: 'Fixed take', items: [], also: [], topic, read: { count: 0, headlines: [] }, editedAt: '2026-12-21T09:00:00Z' }
    const live = await addArticle({ issue: article({ headline: 'Live' }) })
    await saveIssue(live, { take: 'Old', by: ana, page: copy })
    put('kept_issue_k1', { id: 'k1', keptAt: '2026-12-20T09:00:00Z', issue: article({ headline: 'Beside' }), web: { off: true, slug: 'x', edited: copy } })
    await settle()
    for (const id of [live, 'k1']) expect((await getArticle(id))!.issue).toMatchObject({ headline: 'Fixed', story: 'Fixed story', topic: 'T' })
    const saved = await getSavedIssue(live)
    expect(saved).toMatchObject({ take: 'Fixed take', takeHeading: 'View', by: ana, page: { headline: 'Fixed' } })
    expect([saved.page!.editedAt, (await getSavedIssue('k1')).edited]).toEqual([undefined, undefined])
  })

  it('leaves one that readers got with its synthesis', async () => {
    week('r1', { format: 'topic', issue: article({ headline: 'Sent' }) })
    resend.state.broadcasts.push({ id: 'b1', status: 'sent', scheduled_at: null, sent_at: '2026-12-22T14:00:00Z', subject: 'Sent', html: '', segment_id: 'x' })
    put('newsletter_draft', { broadcastId: 'b1', synthesisId: 'r1', stories: [] })
    await settle()
    expect([await headlines(), newsletterOf('r1').issue!.headline]).toEqual([[], 'Sent'])
  })

  it('never takes the place of an article that leads already', async () => {
    const id = await addArticle({ issue: article({ headline: 'Chosen' }) })
    await saveLead(id)
    put('newsletter_next', { issue: article({ headline: 'Waiting' }) })
    await settle()
    expect(await leads()).toBe('Chosen')
  })
})
