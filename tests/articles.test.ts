import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'

const { store, writeTopicIssue, writeTrendsIssue, hooks } = vi.hoisted(() => ({ store: new Map<string, string>(), writeTopicIssue: vi.fn(), writeTrendsIssue: vi.fn(), hooks: { beforeUpdate: null as null | (() => void) } }))

/** The settings table, in memory. There are no weekly runs. */
vi.mock('@/lib/db', async () => {
  const { PgDialect } = await vi.importActual<typeof import('drizzle-orm/pg-core')>('drizzle-orm/pg-core')
  const dialect = new PgDialect()
  const read = (where: SQL) => {
    const { sql, params } = dialect.sqlToQuery(where)
    if (!sql.includes('"settings"')) return []
    const keys = sql.includes('left(') ? [...store.keys()].filter((k) => k.startsWith(String(params[1]))) : params.map(String).filter((k) => store.has(k))
    return keys.map((key) => ({ key, value: store.get(key)!, updatedAt: new Date(0), at: new Date(0) }))
  }
  const chain = (rows: unknown[]): object => Object.assign(Promise.resolve(rows), { orderBy: () => chain(rows), limit: () => chain(rows) })
  return {
    db: {
      select: () => ({ from: () => ({ where: (where: SQL) => chain(read(where)) }) }),
      insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value), onConflictDoNothing: () => ({ returning: async () => (store.has(key) ? [] : (store.set(key, value), [{ key }])) }) }) }),
      delete: () => ({ where: async (where: SQL) => void store.delete(String(dialect.sqlToQuery(where).params[0])) }),
      update: () => ({
        set: ({ value }: { value: string }) => ({
          where: (where: SQL) => ({
            returning: async () => {
              hooks.beforeUpdate?.()
              hooks.beforeUpdate = null
              const [key, was] = dialect.sqlToQuery(where).params.map(String)
              if (store.get(key) !== was) return []
              store.set(key, value)
              return [{ key }]
            },
          }),
        }),
      }),
    },
  }
})
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'news@acme.example' }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }), publicAbout: () => 'Acme' }))
vi.mock('@/lib/people', () => ({ getPerson: async (id: string) => ({ id, name: 'Ana', photo: null }), renamePerson: vi.fn(), authorNow: async (by: object) => by }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({}) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/strategy-settings', () => ({ getStrategy: async () => '' }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/topic-writer', () => ({ TopicError: class TopicError extends Error {}, writeTopicIssue, draw: vi.fn(), loadArticles: async () => [], suggestTopics: vi.fn() }))
vi.mock('@/lib/trend-issue', () => ({ writeTrendsIssue }))

import { approveArticle, chooseLead, chooseSurvey, deleteArticle, draftArticle, listArticles, loadArticle, moveDrafts, nameEmail, passLead, rewrite, saveArticleTake, saveWords, startBlank, testArticle, viewArticle, viewLead, writeArticle, writeTrendsArticle } from '@/lib/articles'
import { currentArticle, getArticle, leadArticle } from '@/lib/article-store'
import { catchUp } from '@/lib/catch-up'
import { changedOnPage, draftIssue, listIssues, newsView, publicIssues, publishByHand, unpublishIssue } from '@/lib/issues'
import { renderIssue } from '@/lib/news-html'
import { deletePage } from '@/lib/delete-page'
import { chooseList } from '@/lib/newsletter'
import { getSavedIssue } from '@/lib/page-store'

const SITE = 'https://distill.example'
const words = { headline: 'Rates are up', preview: '', intro: 'I', story: '## Why\n\nMany reasons.', nearby: '', moment: '', links: '', signoff: 'Bye' }
const WEEKLY = JSON.stringify({ broadcastId: 'weekly', synthesisId: 'run' })
let resend: ReturnType<typeof fakeResend>

const file = { ...words, topic: '', takeHeading: '', take: '', photoAlt: '' }
/** An article that no newsletter has anything to do with */
const written = (patch: object = {}) => loadArticle(null, { ...file, ...patch }, 'u1', SITE)
/** One that leads the next newsletter, with its draft in Resend */
async function leading(patch: object = {}) {
  const id = await written(patch)
  await chooseLead(id, SITE)
  return id
}
const email = async () => (await viewLead(JSON.parse(JSON.stringify(store.get('newsletter_segment_id') ?? null))))!
const draft = async () => (await email()).draft!
const was = async (id: string) => (await getArticle(id))!.issue!.savedAt
const drafts = () => resend.state.broadcasts.map((b) => b.subject)

beforeEach(() => {
  store.clear()
  hooks.beforeUpdate = null
  resend = fakeResend()
  resend.state.segments.push({ id: 'list', name: 'Readers' })
  resend.state.contacts.push({ id: 'c1', email: 'sam@acme.example', unsubscribed: false, segments: ['list', 'other'] }, { id: 'c2', email: 'left@acme.example', unsubscribed: true, segments: ['list'] })
  resend.state.broadcasts.push({ id: 'weekly', status: 'draft', scheduled_at: null, sent_at: null, subject: 'The week', html: '<p>The week</p>', segment_id: 'list' })
  store.set('newsletter_segment_id', 'list')
  store.set('newsletter_draft', WEEKLY)
  writeTopicIssue.mockReset().mockResolvedValue({ ...words, topic: 'rates', questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: 's' })
  writeTrendsIssue.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(String(init.body)) : undefined)
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  })
  return () => vi.unstubAllGlobals()
})

describe('an article', () => {
  it('can be written, changed and published without any newsletter', async () => {
    const id = await writeArticle(null, { topic: 'why are rates up?' }, SITE)
    await saveWords(id, { ...words, headline: 'Rates rise' }, await was(id), SITE)
    await saveArticleTake(id, 'Mine', SITE, { id: 'u1', name: '' }, '')
    expect(await publicIssues(Date.now() + 1000)).toEqual([])
    await publishByHand(id)
    expect(await publicIssues(Date.now() + 1000)).toMatchObject([{ headline: 'Rates rise', take: 'Mine', slug: 'rates-rise' }])
    expect(await viewArticle(id)).toMatchObject({ written: true, out: false })
    // Resend was never asked for anything, and the survey is as it was
    expect([resend.state.calls, resend.state.sent, drafts(), store.get('newsletter_draft')]).toEqual([[], [], ['The week'], WEEKLY])
  })

  it('goes on the page under the day it is published, and keeps that day', async () => {
    const id = await written()
    vi.useFakeTimers({ now: Date.now() + 3 * 86_400_000, toFake: ['Date'] })
    const day = new Date().toISOString()
    await publishByHand(id)
    vi.setSystemTime(Date.now() + 86_400_000)
    await saveWords(id, { ...words, intro: 'Later' }, await was(id), SITE)
    await publishByHand(id)
    vi.useRealTimers()
    expect((await getSavedIssue(id)).page).toMatchObject({ at: day, intro: 'Later' })
  })

  it('can change after it was published, and the page says so until it is updated', async () => {
    const id = await written()
    await publishByHand(id)
    expect(await changedOnPage([id])).toEqual([])
    await saveWords(id, { ...words, headline: 'New words' }, await was(id), SITE)
    expect(await changedOnPage([id])).toEqual([{ id, headline: 'Rates are up' }])
    // Its editor shows the latest words, and readers the published ones
    expect((await draftIssue(id))!.headline).toBe('New words')
    expect((await publicIssues())[0].headline).toBe('Rates are up')
    await publishByHand(id)
    expect((await publicIssues())[0]).toMatchObject({ headline: 'New words', slug: 'rates-are-up' })
    expect(await changedOnPage([id])).toEqual([])
  })

  it('only says how much was read when Distill wrote it from that', async () => {
    const reads = async (id: string) => (await draftIssue(id))!.read
    expect(await reads(await written())).toEqual({ count: 0, headlines: [] })
    store.set('trend_report_2026-Q4', JSON.stringify({ quarter: '2026-Q4', trends: [] }))
    writeTrendsIssue.mockResolvedValue({ ...words, topic: 'Q4', report: '2026-Q4', questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: 's' })
    expect(await reads(await writeTrendsArticle(null, '2026-Q4', SITE))).toEqual({ count: 0, headlines: [] })
  })

  it('starts blank, signed off as the last one', async () => {
    await written()
    const id = await startBlank()
    expect((await getArticle(id))!.issue!.signoff).toBe('Bye')
    expect(await viewArticle(id)).toMatchObject({ written: false })
    expect(await publishByHand(id)).toBe(false)
    await expect(chooseLead(id, SITE)).rejects.toThrow('Write a headline and a story first')
    expect(await leadArticle()).toBeNull()
  })

  it("starts from the quarter's trend report, once there is one", async () => {
    await expect(writeTrendsArticle(null, '2026-Q4', SITE)).rejects.toThrow("Q4 2026 hasn't been written yet")
    store.set('trend_report_2026-Q4', JSON.stringify({ quarter: '2026-Q4', trends: [] }))
    writeTrendsIssue.mockImplementation(async ({ quarter }: { quarter: string }) => ({ ...words, headline: 'Prices moved', topic: 'Q4 2026 trends', report: quarter, questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: `${writeTrendsIssue.mock.calls.length}` }))
    const id = await writeTrendsArticle(null, '2026-Q4', SITE)
    await chooseLead(id, SITE)
    // After a new tone it is written from the same report, not as a topic
    expect(await rewrite(SITE)).toBe(id)
    expect([writeTrendsIssue.mock.calls.length, writeTopicIssue.mock.calls.length]).toEqual([2, 0])
  })

  it('never saves over what someone else saved meanwhile', async () => {
    const id = await written()
    const key = `extra_issue_${id}`
    const savedAt = await was(id)
    hooks.beforeUpdate = () => {
      const other = JSON.parse(store.get(key)!)
      store.set(key, JSON.stringify({ ...other, issue: { ...other.issue, headline: 'Theirs', savedAt: 'later' } }))
    }
    await expect(saveWords(id, { ...words, headline: 'Mine' }, savedAt, SITE)).rejects.toThrow('changed after you opened the page')
    expect((await getArticle(id))!.issue!.headline).toBe('Theirs')
  })

  it('is deleted with its take and its draft, unless readers have it', async () => {
    const id = await leading()
    await saveArticleTake(id, 'Mine', SITE, null, '')
    await publishByHand(id)
    await expect(deleteArticle(id)).rejects.toThrow('Unpublish it first')
    await unpublishIssue(id, true)
    await deleteArticle(id)
    expect([...store.keys()].filter((k) => k.includes(id) || store.get(k) === id)).toEqual([])
    expect(drafts()).toEqual([])
  })
})

describe('a newsletter that leads with an article', () => {
  it('can take any, published or not, and sends nothing by itself', async () => {
    const id = await written()
    await publishByHand(id)
    const { page } = await getSavedIssue(id)
    await chooseLead(id, SITE)
    expect(await email()).toMatchObject({ id, behind: false, out: false, draft: { subject: 'Rates are up', status: 'draft', ownList: true } })
    expect((await getSavedIssue(id)).page).toEqual(page)
    expect(resend.state.sent).toEqual([])
  })

  it('takes the place of a survey that was waiting, in Resend too', async () => {
    await leading()
    expect(drafts()).toEqual(['Rates are up'])
    expect(JSON.parse(store.get('newsletter_draft')!)).toEqual({ synthesisId: 'run' })
  })

  it('leaves a survey alone that is on its way', async () => {
    Object.assign(resend.state.broadcasts[0], { status: 'scheduled', scheduled_at: '2030-01-01T00:00:00Z' })
    await leading()
    expect(drafts()).toEqual(['The week', 'Rates are up'])
    expect(store.get('newsletter_draft')).toBe(WEEKLY)
  })

  it('has one draft at a time, for the article that was chosen last', async () => {
    const first = await leading()
    const second = await leading({ headline: 'Venues close' })
    expect(drafts()).toEqual(['Venues close'])
    expect((await getArticle(first))!.broadcastId).toBeUndefined()
    // Changing the one that no longer leads doesn't bring its draft back
    await saveWords(first, { ...words, headline: 'Changed' }, await was(first), SITE)
    expect(drafts()).toEqual(['Venues close'])
    await chooseLead(first, SITE)
    expect([drafts(), (await email()).id === first, (await getArticle(second))!.issue!.headline]).toEqual([['Changed'], true, 'Venues close'])
  })

  it('follows every change to the article', async () => {
    const id = await leading()
    await saveWords(id, { ...words, headline: 'Rates fell' }, await was(id), SITE)
    await saveArticleTake(id, 'My view', SITE, null, '')
    expect(await draft()).toMatchObject({ subject: 'Rates fell', html: expect.stringContaining('My view') })
    expect((await email()).behind).toBe(false)
  })

  it("goes under the newsletter's name and the company's, or a title of its own", async () => {
    store.set('email_design', JSON.stringify({ newsletter: { name: 'This week in events' } }))
    store.set('company_name', 'Acme')
    const id = await leading()
    expect((await draft()).html).toMatch(/This week in events<br><span[^>]*>Issue 1 \| Acme</)
    await nameEmail(id, 'Q4 <trends>', SITE)
    expect(await draft()).toMatchObject({ subject: 'Q4 <trends> | Rates are up', html: expect.stringContaining('Q4 &lt;trends&gt;') })
    expect((await draft()).html).not.toContain('This week in events')
    await publishByHand(id)
    expect((await publicIssues(Date.now() + 1000))[0]).not.toHaveProperty('label')
    await nameEmail(id, '', SITE)
    expect((await email()).label).toBe('')
  })

  it('has the next number, and a new one when another newsletter goes out first', async () => {
    const id = await leading()
    expect((await draft()).html).toContain('>Issue 1<')
    const read = (await draft()).version
    resend.state.broadcasts.push({ id: 'other', name: 'Newsletter: The week', status: 'sent', scheduled_at: null, sent_at: '2026-01-05T14:00:00Z', segment_id: 'list' })
    expect((await email()).behind).toBe(true)
    await expect(approveArticle(id, read)).rejects.toThrow()
    expect(resend.state.sent).toEqual([])
    await draftArticle(id, SITE)
    expect(await email()).toMatchObject({ behind: false })
    expect((await draft()).html).toContain('>Issue 2<')
    await approveArticle(id, (await draft()).version)
    await chooseLead(await written({ headline: 'The next' }), SITE)
    expect((await draft()).html).toContain('>Issue 3<')
  })

  it('goes to the readers only when a person sends it, and then onto the web page', async () => {
    const id = await leading()
    await approveArticle(id, (await draft()).version)
    expect(resend.state.sent).toEqual([{ id: (await getArticle(id))!.broadcastId, to: ['sam@acme.example'] }])
    expect(await publicIssues(Date.now() + 1000)).toMatchObject([{ headline: 'Rates are up' }])
    expect(await listIssues(Date.now() + 1000)).toMatchObject([{ id, article: true, state: 'live' }])
    expect([await email(), await viewArticle(id)]).toMatchObject([{ out: true }, { out: true }])
    for (const change of [() => saveArticleTake(id, 'Late', SITE, null, ''), () => nameEmail(id, 'X', SITE), () => writeArticle(id, { topic: 'other' }, SITE), () => draftArticle(id, SITE), () => deleteArticle(id), () => chooseLead(id, SITE)]) await expect(change()).rejects.toThrow('already been')
    expect(resend.state.sent).toHaveLength(1)
  })

  it('sends the words that were approved to the page, also when that had older ones', async () => {
    const id = await leading()
    await publishByHand(id)
    const { page } = await getSavedIssue(id)
    await saveWords(id, { ...words, headline: 'New words' }, await was(id), SITE)
    await approveArticle(id, (await draft()).version, new Date(Date.now() + 3_600_000).toISOString())
    expect((await publicIssues(Date.now() + 1000))[0]).toMatchObject({ headline: 'New words', slug: page!.slug, at: page!.at })
  })

  it('puts an article on the page at the time its email is scheduled for, and takes it back', async () => {
    const id = await leading()
    const at = new Date(Date.now() + 3_600_000).toISOString()
    await approveArticle(id, (await draft()).version, at)
    expect(await publicIssues()).toEqual([])
    expect(await listArticles()).toMatchObject([{ state: 'scheduled', at }])
    await expect(deleteArticle(id)).rejects.toThrow("can't be deleted")
    // Cancelled in Resend, it can be changed and scheduled again
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'draft', scheduled_at: null })
    await listArticles()
    expect((await getSavedIssue(id)).page).toBeUndefined()
    await nameEmail(id, 'Another name', SITE)
    expect((await draft()).html).toContain('Another name')
  })

  it('keeps an article that readers could see already when its email is cancelled', async () => {
    const id = await leading()
    await publishByHand(id)
    await approveArticle(id, (await draft()).version, new Date(Date.now() + 3_600_000).toISOString())
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'canceled', scheduled_at: null })
    await listArticles()
    expect(await publicIssues(Date.now() + 1000)).toHaveLength(1)
  })

  it('can still change an article that was cancelled, long after another was chosen', async () => {
    const id = await leading()
    await approveArticle(id, (await draft()).version, new Date(Date.now() + 3_600_000).toISOString())
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'draft', scheduled_at: null })
    await leading({ headline: 'Venues close' })
    vi.useFakeTimers({ now: Date.now() + 86_400_000, toFake: ['Date'] })
    expect(await viewArticle(id)).toMatchObject({ out: false })
    await saveWords(id, { ...words, headline: 'Fixed' }, await was(id), SITE)
    await chooseLead(id, SITE)
    vi.useRealTimers()
    expect((await leadArticle())!.issue!.headline).toBe('Fixed')
  })

  it('leaves the page as someone corrected it when its email was scheduled in Resend', async () => {
    const id = await leading()
    await publishByHand(id)
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'scheduled', scheduled_at: new Date(Date.now() + 3_600_000).toISOString() })
    await listArticles()
    const { page, ...saved } = await getSavedIssue(id)
    store.set(`issue_${id}`, JSON.stringify({ ...saved, page: { ...page, headline: 'Put right', editedAt: new Date().toISOString() } }))
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'sent', sent_at: new Date().toISOString() })
    await listArticles()
    expect((await publicIssues())[0].headline).toBe('Put right')
  })

  it('makes way for a survey once its email went out, and not before', async () => {
    await leading()
    await passLead()
    expect(await leadArticle()).not.toBeNull()
    await approveArticle((await leadArticle())!.id, (await draft()).version)
    await passLead()
    expect(await leadArticle()).toBeNull()
  })

  it('leaves a scheduled one to go out when another is chosen', async () => {
    const first = await leading()
    await approveArticle(first, (await draft()).version, new Date(Date.now() + 3_600_000).toISOString())
    await leading({ headline: 'Venues close' })
    expect(resend.state.broadcasts.map((b) => [b.subject, b.status])).toEqual([['Rates are up', 'scheduled'], ['Venues close', 'draft']])
  })

  it("isn't sent when it changed after it was read, or the draft is behind", async () => {
    const id = await leading()
    const { version } = await draft()
    await saveWords(id, { ...words, headline: 'New' }, await was(id), SITE)
    await expect(approveArticle(id, version)).rejects.toThrow('changed after you opened')
    // Resend was down for a moment, so the take is saved and the draft doesn't have it
    store.set(`issue_${id}`, JSON.stringify({ ...(await getSavedIssue(id)), take: 'Mine' }))
    const now = await email()
    expect(now.behind).toBe(true)
    await expect(approveArticle(id, now.draft!.version)).rejects.toThrow('before your latest changes')
    expect(resend.state.sent).toEqual([])
  })

  it("isn't sent when a colleague saves a change while it is being checked", async () => {
    const id = await leading()
    const { version } = await draft()
    const { calls, broadcasts } = resend.state
    calls.push = (...made) => {
      if (made[0].includes('contacts')) broadcasts.at(-1)!.html = 'Not read by anyone'
      return Array.prototype.push.apply(calls, made)
    }
    await expect(approveArticle(id, version)).rejects.toThrow('changed after you opened')
    expect(resend.state.sent).toEqual([])
  })

  it('brings an older version on the page in step once Resend sent it', async () => {
    const id = await leading()
    await publishByHand(id)
    await saveWords(id, { ...words, headline: 'New words' }, await was(id), SITE)
    const { page } = await getSavedIssue(id)
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'sent', sent_at: new Date().toISOString() })
    await listArticles()
    expect((await getSavedIssue(id)).page).toMatchObject({ headline: 'New words', slug: page!.slug, at: page!.at })
  })

  it("isn't sent twice when Resend no longer has it", async () => {
    const id = await leading()
    await approveArticle(id, (await draft()).version)
    resend.state.broadcasts.pop()
    await expect(draftArticle(id, SITE)).rejects.toThrow('already been sent')
    expect(await email()).toMatchObject({ out: true, draft: null })
  })

  it('can be drafted again when its draft was deleted or cancelled in Resend', async () => {
    const id = await leading()
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'canceled' })
    expect(await email()).toMatchObject({ behind: true, out: false })
    await draftArticle(id, SITE)
    resend.state.broadcasts.pop()
    expect(await email()).toMatchObject({ behind: true, out: false, draft: null })
    await draftArticle(id, SITE)
    expect(await email()).toMatchObject({ behind: false, draft: { status: 'draft' } })
  })

  it("isn't taken for sent when it was deleted in Resend before its time", async () => {
    const id = await leading()
    await approveArticle(id, (await draft()).version, new Date(Date.now() + 3_600_000).toISOString())
    expect((await getSavedIssue(id)).page?.scheduled).toBe(true)
    resend.state.broadcasts.pop()
    expect(await listArticles()).toMatchObject([{ state: 'draft' }])
    expect((await getSavedIssue(id)).page).toBeUndefined()
    // Still so once that time has passed
    expect((await getArticle(id))!.approvedAt).toBeUndefined()
    expect((await email()).out).toBe(false)
  })

  it('keeps what was written when its draft could not be made', async () => {
    const id = await written()
    resend.state.restricted = true
    await chooseLead(id, SITE)
    resend.state.restricted = false
    expect((await leadArticle())!.id).toBe(id)
    expect(await email()).toMatchObject({ behind: true, out: false, draft: null })
  })

  it('sends a test to the addresses given and nobody else', async () => {
    const id = await leading()
    expect(await testArticle(id, ['me@acme.example'], SITE)).toBe(1)
    expect(resend.state.emails).toMatchObject([{ to: 'me@acme.example' }])
    expect(resend.state.sent).toEqual([])
  })

  it('follows the list when another is chosen', async () => {
    await leading()
    resend.state.segments.push({ id: 'other', name: 'Other' })
    await chooseList('other')
    await moveDrafts()
    expect((await viewLead('other'))!.draft!.ownList).toBe(true)
  })

  it('keeps its article when there is no news for a survey', async () => {
    const id = await leading()
    await expect(chooseSurvey(SITE)).rejects.toThrow()
    expect((await leadArticle())!.id).toBe(id)
  })

  it('is what LinkedIn posts are about, or else the newest published one', async () => {
    const [published, draftOnly] = [await written(), await written({ headline: 'Venues close' })]
    expect(await currentArticle(null)).toBeNull()
    await publishByHand(published)
    expect((await currentArticle({ format: 'topic' }))!.id).toBe(published)
    // A survey stands for itself
    expect(await currentArticle({ format: 'survey' })).toBeNull()
    await chooseLead(draftOnly, SITE)
    expect((await currentArticle({ format: 'survey' }))!.id).toBe(draftOnly)
  })
})

describe('deleting a web page', () => {
  const sent = async () => {
    const id = await leading()
    await saveArticleTake(id, 'Mine', SITE, null, '')
    await approveArticle(id, (await draft()).version)
    await listArticles()
    return id
  }

  it('is only for one that is off the page, and keeps the issue and its email', async () => {
    const id = await sent()
    await expect(deletePage(id)).rejects.toThrow('Unpublish it first')
    expect(await publicIssues()).toHaveLength(1)
    await unpublishIssue(id, true)
    await deletePage(id)
    expect((await listIssues()).find((i) => i.id === id)).toMatchObject({ deleted: true, state: 'off' })
    expect((await getSavedIssue(id)).take).toBe('Mine')
    expect((await listArticles()).map((e) => [e.id, e.state])).toEqual([[id, 'sent']])
    expect((await draft()).html).toContain('Many reasons.')
  })

  it('is for good: neither a check against Resend nor an old screen brings it back', async () => {
    const id = await sent()
    await unpublishIssue(id, true)
    await deletePage(id)
    await listArticles()
    expect(await publishByHand(id)).toBe(false)
    expect(await publicIssues()).toEqual([])
  })

  it('refuses one whose email is still to go out, and makes nothing up for one that is gone', async () => {
    const id = await written()
    await expect(deletePage(id)).rejects.toThrow("hasn't gone out yet")
    expect((await listIssues()).find((i) => i.id === id)!.deleted).toBeUndefined()
    await deletePage('no-such-issue')
    expect(store.has('issue_no-such-issue')).toBe(false)
  })
})

describe('when the web page is on', () => {
  const HOME = 'https://acme.example/news'
  const turn = (on: boolean) => store.set('newsletter_page', JSON.stringify({ on, address: HOME }))
  const html = () => String(resend.state.broadcasts.at(-1)!.html)
  const AT = '2030-01-01T09:00:00Z'
  beforeEach(() => turn(true))

  it('sends an email that leads to the issue, at the address and the places it will have', async () => {
    const id = await leading()
    expect(html()).toContain(`href="${HOME}/rates-are-up"`)
    expect(html()).toContain('Read it on acme.example')
    expect(html()).not.toContain('Many reasons.')
    const seen = await email()
    expect(seen).toMatchObject({ behind: false, draft: { address: `${HOME}/rates-are-up` } })
    await approveArticle(id, seen.draft!.version, AT)
    const [page] = await publicIssues(Date.parse(AT))
    expect(page).toMatchObject({ slug: 'rates-are-up', at: new Date(AT).toISOString() })
    const shown = renderIssue(await newsView(SITE), page)
    const places = [...html().matchAll(/rates-are-up#([a-z0-9-]+)"/g)].map(([, place]) => place)
    expect(places).toEqual(['story-why'])
    for (const place of places) expect(shown).toContain(`id="${place}"`)
  })

  it('follows a new headline, and gives a second issue with the same one its own address', async () => {
    const first = await leading()
    await publishByHand(first)
    const second = await leading()
    expect(html()).toContain(`${HOME}/rates-are-up-2"`)
    await saveWords(second, { ...words, headline: 'Join' }, await was(second), SITE)
    // Where the sign-up form is
    expect(html()).toContain(`${HOME}/join-2"`)
  })

  it.each([
    ['the page was switched off', async () => turn(false)],
    ['the issue was taken off it', async (id: string) => unpublishIssue(id, true)],
  ])('is not sent once %s, until its draft holds the whole issue', async (_why, change) => {
    const id = await leading()
    const seen = await email()
    await change(id)
    expect((await email()).behind).toBe(true)
    await expect(approveArticle(id, seen.draft!.version, AT)).rejects.toThrow('before your latest changes')
    expect(resend.state.sent).toEqual([])
    await draftArticle(id, SITE)
    expect(html()).toContain('Many reasons.')
    const now = await email()
    expect(now).toMatchObject({ behind: false, draft: { address: null } })
    await approveArticle(id, now.draft!.version, AT)
    expect(resend.state.sent).toHaveLength(1)
  })

  it('holds the whole issue when that was chosen', async () => {
    store.set('email_design', JSON.stringify({ newsletter: { email: 'whole' } }))
    await leading()
    expect(html()).toContain('Many reasons.')
  })

  it('has its page as soon as someone follows the link, also when it was sent from Resend', async () => {
    const id = await leading()
    expect([await catchUp('rates-are-up'), await publicIssues()]).toEqual([false, []])
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'sent', sent_at: '2026-12-24 08:00:00.000+00' })
    const before = resend.state.calls.length
    expect(await catchUp('something-else')).toBe(false)
    expect(resend.state.calls).toHaveLength(before)
    // Resend was asked a moment ago, and isn't again for everyone who opens the address
    expect([await catchUp('rates-are-up'), resend.state.calls.length]).toEqual([false, before])
    vi.useFakeTimers({ now: Date.now() + 20_000, toFake: ['Date'] })
    expect(await catchUp('rates-are-up')).toBe(true)
    vi.useRealTimers()
    expect((await getSavedIssue(id)).page).toMatchObject({ slug: 'rates-are-up' })
  })

  it('never asks Resend about one that was taken off', async () => {
    const id = await leading()
    await unpublishIssue(id, true)
    const before = resend.state.calls.length
    expect([await catchUp('rates-are-up'), resend.state.calls.length]).toEqual([false, before])
  })

  it('has an address of its own when another article takes its place', async () => {
    const id = await leading()
    await publishByHand(id)
    await unpublishIssue(id, true)
    expect((await getSavedIssue(id)).slug).toBe('rates-are-up')
    await loadArticle(id, { ...words, headline: 'Venues close', topic: '', takeHeading: '', take: 'Mine', photoAlt: '' }, 'u1', SITE)
    expect(await getSavedIssue(id)).toMatchObject({ off: true, take: 'Mine' })
    await publishByHand(id)
    expect((await publicIssues())[0]).toMatchObject({ slug: 'venues-close' })
  })
})
