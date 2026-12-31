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
      insert: () => ({ values: ({ key, value }: { key: string; value: string }) => Object.assign(Promise.resolve(void (store.has(key) || store.set(key, value))), { onConflictDoUpdate: async () => void store.set(key, value) }) }),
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

import { approveExtra, deleteExtra, draftExtra, listExtras, loadExtra, moveExtras, nameExtra, saveExtraTake, saveExtraWords, startBlank, startExtra, testExtra, unsentExtras, viewExtra, writeExtra, writeExtraTrends } from '@/lib/extra-issues'
import { getExtra } from '@/lib/extra-store'
import { catchUp } from '@/lib/catch-up'
import { changedOnPage, comingIssue, draftIssue, listIssues, newestIssue, newsView, publicIssues, publishByHand, unpublishIssue } from '@/lib/issues'
import { renderIssue } from '@/lib/news-html'
import { deletePage } from '@/lib/delete-page'
import { chooseList, fromFile } from '@/lib/newsletter'
import { changeNextPicture, saveNextTake, saveNextWords, viewNext } from '@/lib/next-issue'
import { dropNext, readNext, saveNext } from '@/lib/next-store'
import { getSavedIssue } from '@/lib/page-store'

const SITE = 'https://distill.example'
const words = { headline: 'Rates are up', preview: '', intro: 'I', story: '## Why\n\nMany reasons.', nearby: '', moment: '', links: '', signoff: 'Bye' }
const WEEKLY = JSON.stringify({ broadcastId: 'weekly', synthesisId: 'run' })
let resend: ReturnType<typeof fakeResend>

const view = async (id: string) => (await viewExtra(id, JSON.parse(JSON.stringify(store.get('newsletter_segment_id') ?? null))))!
async function written(label = 'Special issue: Q4 trends') {
  const id = await startExtra(label)
  await loadExtra(id, { ...words, topic: '', takeHeading: '', take: '', photoAlt: '' }, 'u1', SITE)
  return id
}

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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(String(init.body)) : undefined)
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  })
  return () => vi.unstubAllGlobals()
})

describe('an extra issue', () => {
  it('gets a draft of its own, and leaves the weekly one alone', async () => {
    const id = await startExtra('Special issue: Q4 <trends>')
    await writeExtra(id, 'why are rates up?', SITE)
    const { draft, behind } = await view(id)
    expect(draft).toMatchObject({ subject: 'Special issue: Q4 <trends>: Rates are up', status: 'draft', ownList: true })
    expect(behind).toBe(false)
    expect(draft!.html).toContain('Special issue: Q4 &lt;trends&gt;')
    expect(resend.state.broadcasts[0]).toMatchObject({ id: 'weekly', subject: 'The week', status: 'draft' })
    expect(store.get('newsletter_draft')).toBe(WEEKLY)
    expect(store.has('newsletter_next')).toBe(false)
    expect(resend.state.sent).toEqual([])
  })

  it("goes by its own title in place of the newsletter's name", async () => {
    store.set('email_design', JSON.stringify({ newsletter: { name: 'This week in events' } }))
    store.set('company_name', 'Acme')
    const id = await written('Q4 trends')
    const draft = (await view(id)).draft!
    expect(draft.subject).toBe('Q4 trends: Rates are up')
    expect(draft.html).toMatch(/Q4 trends<br><span[^>]*>Acme</)
    expect(draft.html).not.toContain('This week in events')
    await nameExtra(id, 'Rates are up', SITE)
    expect((await view(id)).draft!.subject).toBe('Rates are up')
  })

  it('has no draft until there is something to read', async () => {
    const id = await startExtra('Special issue')
    await startBlank(id)
    await saveExtraTake(id, 'Mine', SITE, { id: 'u1', name: '' }, '')
    expect(await view(id)).toMatchObject({ written: false, draft: null, take: { take: 'Mine' } })
    await expect(draftExtra(id, SITE)).rejects.toThrow('Write a subject line')
    await saveExtraWords(id, words, (await getExtra(id))!.issue!.savedAt, SITE)
    expect((await view(id)).draft!.html).toContain('Mine')
  })

  it("starts from the quarter's trend report, once there is one", async () => {
    const id = await startExtra('Q4 2026 trends')
    await expect(writeExtraTrends(id, '2026-Q4', SITE)).rejects.toThrow("Q4 2026 hasn't been written yet")
    store.set('trend_report_2026-Q4', JSON.stringify({ quarter: '2026-Q4', trends: [] }))
    writeTrendsIssue.mockResolvedValue({ ...words, headline: 'Prices moved', topic: 'Q4 2026 trends', questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: 's' })
    await writeExtraTrends(id, '2026-Q4', SITE)
    expect(writeTrendsIssue.mock.calls[0][0]).toMatchObject({ quarter: '2026-Q4' })
    expect((await view(id)).draft).toMatchObject({ subject: 'Q4 2026 trends: Prices moved', status: 'draft' })
    expect(resend.state.sent).toEqual([])
  })

  it('can wait beside another', async () => {
    const [a, b] = [await written('One'), await written('Two')]
    expect((await view(a)).draft!.id).not.toBe((await view(b)).draft!.id)
    expect((await listExtras()).map((r) => [r.label, r.state])).toEqual(expect.arrayContaining([['One', 'draft'], ['Two', 'draft']]))
  })

  it('goes to the readers only when a person sends it, and then onto the web page', async () => {
    const id = await written()
    await approveExtra(id, (await view(id)).draft!.version)
    expect(resend.state.sent).toEqual([{ id: (await getExtra(id))!.broadcastId, to: ['sam@acme.example'] }])
    expect(await publicIssues(Date.now() + 1000)).toMatchObject([{ headline: 'Rates are up', label: 'Special issue: Q4 trends', read: { count: 0, headlines: [] } }])
    expect(await listIssues(Date.now() + 1000)).toMatchObject([{ id, label: 'Special issue: Q4 trends', state: 'live' }])
    expect(await view(id)).toMatchObject({ out: true })
    for (const change of [saveExtraTake(id, 'Late', SITE, null, ''), nameExtra(id, 'X', SITE), writeExtra(id, 'other', SITE), draftExtra(id, SITE), deleteExtra(id)]) await expect(change).rejects.toThrow('already been sent')
    expect(resend.state.sent).toHaveLength(1)
  })

  it('goes on the web page at the time it is scheduled for', async () => {
    const id = await written()
    const at = new Date(Date.now() + 3_600_000).toISOString()
    await approveExtra(id, (await view(id)).draft!.version, at)
    expect(await publicIssues()).toEqual([])
    expect(await listExtras()).toMatchObject([{ state: 'scheduled', at }])
    await expect(deleteExtra(id)).rejects.toThrow("can't be deleted")
    // Cancelled in Resend, it can be changed and scheduled again
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'draft', scheduled_at: null })
    await listExtras()
    expect((await getSavedIssue(id)).page).toBeUndefined()
    await nameExtra(id, 'Another name', SITE)
    expect((await view(id)).draft!.html).toContain('Another name')
  })

  it("isn't sent when it changed after it was read, or the draft is behind", async () => {
    const id = await written()
    const { version } = (await view(id)).draft!
    await saveExtraWords(id, { ...words, headline: 'New' }, (await getExtra(id))!.issue!.savedAt, SITE)
    await expect(approveExtra(id, version)).rejects.toThrow('changed after you opened')
    resend.state.restricted = true
    await expect(saveExtraTake(id, 'Mine', SITE, null, '')).rejects.toThrow()
    resend.state.restricted = false
    // Resend was down for a moment, so the take is saved and the draft doesn't have it
    const saved = await getSavedIssue(id)
    store.set(`issue_${id}`, JSON.stringify({ ...saved, take: 'Mine' }))
    const now = await view(id)
    expect(now.behind).toBe(true)
    await expect(approveExtra(id, now.draft!.version)).rejects.toThrow('before your latest changes')
    expect(resend.state.sent).toEqual([])
  })

  it("isn't sent when a colleague saves a change while it is being checked", async () => {
    const id = await written()
    const { version } = (await view(id)).draft!
    const { calls, broadcasts } = resend.state
    calls.push = (...made) => {
      if (made[0].includes('contacts')) broadcasts.at(-1)!.html = 'Not read by anyone'
      return Array.prototype.push.apply(calls, made)
    }
    await expect(approveExtra(id, version)).rejects.toThrow('changed after you opened')
    expect(resend.state.sent).toEqual([])
  })

  it('says when the page has an older version, and brings it in step once Resend sent it', async () => {
    const id = await written()
    await publishByHand(id)
    expect(await changedOnPage([id])).toEqual([])
    await saveExtraWords(id, { ...words, headline: 'New words' }, (await getExtra(id))!.issue!.savedAt, SITE)
    expect(await changedOnPage([id])).toEqual([{ id, headline: 'Rates are up' }])
    const { page } = await getSavedIssue(id)
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'sent', sent_at: new Date().toISOString() })
    await listExtras()
    expect((await getSavedIssue(id)).page).toMatchObject({ headline: 'New words', slug: page!.slug, at: page!.at })
  })

  it("isn't sent twice when Resend no longer has it", async () => {
    const id = await written()
    await approveExtra(id, (await view(id)).draft!.version)
    resend.state.broadcasts.pop()
    await expect(draftExtra(id, SITE)).rejects.toThrow('already been sent')
    expect(await view(id)).toMatchObject({ out: true, draft: null })
  })

  it('can be drafted again when its draft was deleted or cancelled in Resend', async () => {
    const id = await written()
    Object.assign(resend.state.broadcasts.at(-1)!, { status: 'canceled' })
    expect(await view(id)).toMatchObject({ behind: true, out: false })
    await draftExtra(id, SITE)
    resend.state.broadcasts.pop()
    expect(await view(id)).toMatchObject({ behind: true, out: false, draft: null })
    await draftExtra(id, SITE)
    expect(await view(id)).toMatchObject({ behind: false, draft: { status: 'draft' } })
  })

  it("isn't taken for sent when it was deleted in Resend before its time", async () => {
    const id = await written()
    await approveExtra(id, (await view(id)).draft!.version, new Date(Date.now() + 3_600_000).toISOString())
    expect((await getSavedIssue(id)).page?.scheduled).toBe(true)
    resend.state.broadcasts.pop()
    expect(await listExtras()).toMatchObject([{ state: 'draft' }])
    expect((await getSavedIssue(id)).page).toBeUndefined()
    // Still so once that time has passed
    expect((await getExtra(id))!.approvedAt).toBeUndefined()
    expect((await view(id)).out).toBe(false)
  })

  it('keeps what was written when Resend is down', async () => {
    const id = await startExtra('Special issue')
    resend.state.restricted = true
    await writeExtra(id, 'why are rates up?', SITE)
    resend.state.restricted = false
    expect(await view(id)).toMatchObject({ written: true, behind: true, draft: null })
  })

  it('starts the next one with the same sign-off', async () => {
    await written()
    const id = await startExtra('Another')
    await startBlank(id)
    expect((await getExtra(id))!.issue!.signoff).toBe('Bye')
  })

  it('never saves over what someone else saved meanwhile', async () => {
    const id = await written()
    const { savedAt } = (await getExtra(id))!.issue!
    const key = `extra_issue_${id}`
    hooks.beforeUpdate = () => {
      const other = JSON.parse(store.get(key)!)
      store.set(key, JSON.stringify({ ...other, issue: { ...other.issue, headline: 'Theirs', savedAt: 'later' } }))
    }
    await expect(saveExtraWords(id, { ...words, headline: 'Mine' }, savedAt, SITE)).rejects.toThrow('changed after you opened the page')
    expect((await getExtra(id))!.issue!.headline).toBe('Theirs')
  })

  it('sends a test to the addresses given and nobody else', async () => {
    const id = await written()
    expect(await testExtra(id, ['me@acme.example'], SITE)).toBe(1)
    expect(resend.state.emails).toMatchObject([{ to: 'me@acme.example' }])
    expect(resend.state.sent).toEqual([])
  })

  it('follows the list when another is chosen', async () => {
    const id = await written()
    resend.state.segments.push({ id: 'other', name: 'Other' })
    await chooseList('other')
    await moveExtras()
    expect((await viewExtra(id, 'other'))!.draft!.ownList).toBe(true)
  })

  it('is deleted with its take and its draft', async () => {
    const id = await written()
    await saveExtraTake(id, 'Mine', SITE, null, '')
    await deleteExtra(id)
    expect(await viewExtra(id, 'list')).toBeNull()
    expect([...store.keys()].filter((k) => k.includes(id))).toEqual([])
    expect(resend.state.broadcasts.map((b) => b.id)).toEqual(['weekly'])
  })

  it('leaves the special issues once it went out, and stays there while it is scheduled', () => {
    const row = (state: 'draft' | 'scheduled' | 'sent') => ({ id: state, label: '', headline: '', state, at: null })
    expect(unsentExtras([row('sent'), row('scheduled'), row('draft')]).map((r) => r.id)).toEqual(['scheduled', 'draft'])
  })
})

describe('the issue that waits for Monday', () => {
  beforeEach(async () => saveNext(await fromFile({ ...words, topic: '', takeHeading: '', take: 'Mine', photoAlt: '' }, 'u1')))
  const was = async () => (await readNext())!.issue.savedAt

  it('can be read as the email it will be, without a draft in Resend', async () => {
    const next = (await viewNext(SITE))!
    expect(next).toMatchObject({ subject: 'Rates are up', take: { take: 'Mine', takeBy: { id: 'u1', name: 'Ana' } } })
    expect(next.html).toContain('Many reasons.')
    expect(next.html).toContain('Mine')
    expect(next.html).not.toContain('%%')
    expect(resend.state.broadcasts).toHaveLength(1)
  })

  it('keeps changes to its words and its take, and sends nothing', async () => {
    await saveNextWords({ ...words, headline: 'Changed' }, await was())
    await saveNextTake('Another view', { id: 'u2', name: '' }, 'My view')
    expect(await readNext()).toMatchObject({ issue: { headline: 'Changed', story: words.story }, take: 'Another view', takeHeading: 'My view', by: { id: 'u2' } })
    await saveNextTake('', null, 'My view')
    expect((await viewNext(SITE))!.take).toEqual({ take: '', takeHeading: '', takeBy: null })
    expect(resend.state).toMatchObject({ sent: [], emails: [] })
  })

  it("doesn't lose what someone else saved meanwhile", async () => {
    const old = await was()
    hooks.beforeUpdate = () => {
      const next = JSON.parse(store.get('newsletter_next')!)
      store.set('newsletter_next', JSON.stringify({ ...next, take: 'Theirs' }))
    }
    await saveNextWords({ ...words, headline: 'First' }, old)
    expect(await readNext()).toMatchObject({ issue: { headline: 'First' }, take: 'Theirs' })
    await saveNext({ ...(await readNext())!, issue: { ...(await readNext())!.issue, savedAt: 'later' } })
    await expect(saveNextWords({ ...words, headline: 'Second' }, old)).rejects.toThrow('changed after you opened')
  })

  it("isn't brought back once Monday has taken it", async () => {
    const old = await was()
    await dropNext()
    await expect(saveNextWords(words, old)).rejects.toThrow("isn't waiting any more")
    await expect(changeNextPicture('remove', old)).rejects.toThrow("isn't waiting any more")
    await expect(saveNextTake('Mine', null, '')).rejects.toThrow("isn't waiting any more")
    expect(await viewNext(SITE)).toBeNull()
    expect(store.has('newsletter_next')).toBe(false)
  })

  it('can be looked at on the Web page tab, but never published from there', async () => {
    const rows = await listIssues()
    expect(rows).toMatchObject([{ id: 'next', headline: 'Rates are up', state: 'off' }])
    expect(newestIssue([{ id: 'next', headline: '', date: '', state: 'off' }, { id: 'week', headline: '', date: '', state: 'live' }], null)!.id).toBe('week')
    expect(await draftIssue('next')).toMatchObject({ headline: 'Rates are up', take: 'Mine' })
    expect(await publicIssues()).toEqual([])
  })
})

describe('deleting a web page', () => {
  const sent = async () => {
    const id = await written()
    await saveExtraTake(id, 'Mine', SITE, null, '')
    await approveExtra(id, (await view(id)).draft!.version)
    await listExtras()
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
    expect((await listExtras()).map((e) => [e.id, e.state])).toEqual([[id, 'sent']])
    expect((await view(id)).draft!.html).toContain('Many reasons.')
  })

  it('is for good: neither a check against Resend nor an old screen brings it back', async () => {
    const id = await sent()
    await unpublishIssue(id, true)
    await deletePage(id)
    await listExtras()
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
    const id = await written()
    expect(html()).toContain(`href="${HOME}/rates-are-up"`)
    expect(html()).toContain('Read it on acme.example')
    expect(html()).not.toContain('Many reasons.')
    const seen = await view(id)
    expect(seen).toMatchObject({ behind: false, draft: { address: `${HOME}/rates-are-up` } })
    await approveExtra(id, seen.draft!.version, AT)
    const [page] = await publicIssues(Date.parse(AT))
    expect(page).toMatchObject({ slug: 'rates-are-up', at: new Date(AT).toISOString() })
    const shown = renderIssue(await newsView(SITE), page)
    const places = [...html().matchAll(/rates-are-up#([a-z0-9-]+)"/g)].map(([, place]) => place)
    expect(places).toEqual(['story-why'])
    for (const place of places) expect(shown).toContain(`id="${place}"`)
  })

  it('follows a new headline, and gives a second issue with the same one its own address', async () => {
    const first = await written()
    await publishByHand(first)
    const second = await written('Another')
    expect(html()).toContain(`${HOME}/rates-are-up-2"`)
    await saveExtraWords(second, { ...words, headline: 'Join' }, (await getExtra(second))!.issue!.savedAt, SITE)
    // Where the sign-up form is
    expect(html()).toContain(`${HOME}/join-2"`)
  })

  it.each([
    ['the page was switched off', async () => turn(false)],
    ['the issue was taken off it', async (id: string) => unpublishIssue(id, true)],
  ])('is not sent once %s, until its draft holds the whole issue', async (_why, change) => {
    const id = await written()
    const seen = await view(id)
    await change(id)
    expect((await view(id)).behind).toBe(true)
    await expect(approveExtra(id, seen.draft!.version, AT)).rejects.toThrow('before your latest changes')
    expect(resend.state.sent).toEqual([])
    await draftExtra(id, SITE)
    expect(html()).toContain('Many reasons.')
    const now = await view(id)
    expect(now).toMatchObject({ behind: false, draft: { address: null } })
    await approveExtra(id, now.draft!.version, AT)
    expect(resend.state.sent).toHaveLength(1)
  })

  it('holds the whole issue when that was chosen', async () => {
    store.set('email_design', JSON.stringify({ newsletter: { email: 'whole' } }))
    await written()
    expect(html()).toContain('Many reasons.')
  })

  it('has its page as soon as someone follows the link, also when it was sent from Resend', async () => {
    const id = await written()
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
    const id = await written()
    await unpublishIssue(id, true)
    const before = resend.state.calls.length
    expect([await catchUp('rates-are-up'), resend.state.calls.length]).toEqual([false, before])
  })

  it('has an address of its own when another article takes its place', async () => {
    const id = await written()
    await publishByHand(id)
    await unpublishIssue(id, true)
    expect((await getSavedIssue(id)).slug).toBe('rates-are-up')
    await loadExtra(id, { ...words, headline: 'Venues close', topic: '', takeHeading: '', take: 'Mine', photoAlt: '' }, 'u1', SITE)
    expect(await getSavedIssue(id)).toMatchObject({ off: true, take: 'Mine' })
    await publishByHand(id)
    expect((await publicIssues())[0]).toMatchObject({ slug: 'venues-close' })
  })

  it('shows the issue as it will be on the page, before it is there', async () => {
    const id = await written()
    expect(await comingIssue(id)).toMatchObject({ slug: 'rates-are-up', headline: 'Rates are up' })
    await unpublishIssue(id, true)
    expect(await comingIssue(id)).toBeNull()
  })
})
