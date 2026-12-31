import { beforeEach, describe, expect, it, vi } from 'vitest'

const { authorNow, state } = vi.hoisted(() => ({ authorNow: vi.fn(), state: { saved: new Map<string, Record<string, unknown>>(), run: null as unknown, runs: [] as unknown[], draft: null as string | null, articles: [] as unknown[] } }))

vi.mock('@/lib/page-store', () => ({
  getPage: async () => ({}),
  photoVersion: async () => null,
  getSavedIssue: async (id: string) => state.saved.get(id) ?? {},
  saveIssue: async (id: string, issue: Record<string, unknown>) => void state.saved.set(id, JSON.parse(JSON.stringify(issue))),
  allSavedIssues: async () => state.saved,
  draftRun: async () => state.draft,
}))
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => (state.run ? [state.run] : []), orderBy: () => Object.assign(Promise.resolve(state.articles), { limit: async () => state.runs }) }) }) }) },
}))
vi.mock('@/lib/people', () => ({ authorNow }))
vi.mock('@/lib/extra-store', () => ({ getExtra: async () => null, allExtras: async () => [], asNewsletter: vi.fn() }))
vi.mock('@/lib/last-edit', async (real) => ({ ...(await real<object>()), allEdits: async () => new Map() }))
vi.mock('@/lib/next-store', () => ({ readNext: async () => null }))
vi.mock('@/lib/story-pictures', () => ({
  storyExtras: async () => [{ picture: { kind: 'drawn', src: '/email-graphic/x.png', alt: 'A rose' } }, { page: 'https://acme.example/how' }],
}))
const design = { stories: 2, why: true, help: true, sources: true, also: true }
vi.mock('@/lib/weekly-email', () => ({
  getEmailDesign: async () => ({ newsletter: { every: 1, start: '', ...design } }),
  getEmailBrand: async () => ({}),
  publicLinks: async () => new Map([['m1', { url: 'https://news.example/a', label: 'news.example' }]]),
}))

import { draftIssue, editIssue, followBroadcast, listIssues, liveIssue, newestIssue, pageBehind, publicIssues, publishByHand, publishIssue, rebuildPage, unpublishIssue } from '@/lib/issues'
import { IssueEditSchema } from '@/lib/newsletter-page'

const story = (title: string, market: string[], help?: string) => ({ title, what: 'W', why: 'Y', market, ...(help ? { help, helpFrom: ['Secret: feature'] } : {}) })
const NOW = Date.parse('2026-12-24T09:00:00Z')
const cast = (status: string, at: string | null = null) => ({ status, scheduled_at: status === 'scheduled' ? at : null, sent_at: status === 'sent' ? at : null })
const live = async (now = NOW) => (await publicIssues(now)).map((i) => i.headline)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  state.saved.clear()
  Object.assign(state, { runs: [{ id: 'r', headline: 'Roses', createdAt: new Date(NOW) }], draft: 'r' })
  Object.assign(design, { stories: 2, help: true })
  state.articles = [{ id: 'm1', title: 'A published headline', stream: null, feedUrl: 'https://news.example/a' }]
  state.run = { id: 'r', periodStart: new Date('2026-12-14T07:00:00Z'), periodEnd: new Date('2026-12-21T07:00:00Z'), newsletter: { headline: 'Roses', intro: 'I', items: [story('One', ['m1', 'private']), story('Two', [], 'We help'), story('Three', [])], also: [] } }
  return () => vi.useRealTimers()
})

describe('publishing an issue', () => {
  it('keeps what readers of the email got, and nothing else', async () => {
    state.saved.set('r', { take: 'Mine' })
    await publishIssue('r')
    const [issue] = await publicIssues()
    expect(issue).toMatchObject({ slug: 'roses', take: 'Mine', read: { count: 1 } })
    expect(issue.items.map((i) => i.title)).toEqual(['One', 'Two'])
    expect(issue.items[0].sources).toEqual([{ url: 'https://news.example/a', label: 'news.example' }])
    expect(issue.items[1]).toMatchObject({ help: 'We help', helpPage: 'https://acme.example/how' })
    expect(issue.items.map((i) => i.picture)).toEqual([{ kind: 'drawn', path: '/email-graphic/x.png', alt: 'A rose' }, undefined])
    // Input ids and the names of features are for inside the company
    expect(JSON.stringify(issue)).not.toMatch(/private|Secret|market/)
  })

  it('leaves out what is switched off in the email', async () => {
    design.help = false
    await publishIssue('r')
    expect(JSON.stringify(await publicIssues())).not.toContain('We help')
  })

  it('keeps the day it was written when it is added by hand', async () => {
    Object.assign(state.run as object, { createdAt: new Date('2026-12-14T07:00:00Z') })
    await publishByHand('r')
    expect((await publicIssues())[0]).toMatchObject({ at: '2026-12-14T07:00:00.000Z', slug: 'roses' })
  })

  it('stays where readers can see it when its email is scheduled, or cancelled again', async () => {
    Object.assign(state.run as object, { createdAt: new Date('2026-12-14T07:00:00Z') })
    await publishByHand('r')
    Object.assign((state.run as { newsletter: object }).newsletter, { headline: 'Tulips' })
    await publishIssue('r', '2026-12-29T14:00:00.000Z', true)
    // With the words that were approved
    expect((await publicIssues())[0]).toMatchObject({ headline: 'Tulips', at: '2026-12-14T07:00:00.000Z', slug: 'roses' })
    await followBroadcast('r', cast('scheduled', '2026-12-29T14:00:00Z'))
    await followBroadcast('r', cast('canceled'))
    expect(await live()).toEqual(['Tulips'])
  })

  it('gives two issues with the same day and headline an address each', async () => {
    state.saved.set('other', { page: { slug: 'roses', at: '2026-12-24T09:00:00.000Z' } })
    await publishIssue('r')
    await publishIssue('r')
    expect((state.saved.get('r') as { page: { slug: string } }).page.slug).toBe('roses-2')
  })

  it('does nothing without a newsletter', async () => {
    state.run = null
    expect(await publishIssue('r')).toBe(false)
    expect(await live()).toEqual([])
  })

  it('keeps its address and the take when it is published again', async () => {
    state.saved.set('r', { take: 'Mine' })
    await publishIssue('r', '2026-12-20T09:00:00.000Z')
    await publishIssue('r')
    expect((await publicIssues())[0]).toMatchObject({ slug: 'roses', take: 'Mine' })
    await unpublishIssue('r', true)
    expect([await live(), state.saved.get('r')]).toEqual([[], { take: 'Mine', off: true, slug: 'roses' }])
    // Links to it work again when it comes back, whatever it is called by then
    Object.assign((state.run as { newsletter: object }).newsletter, { headline: 'Tulips' })
    await publishIssue('r')
    expect((await publicIssues())[0]).toMatchObject({ slug: 'roses', headline: 'Tulips' })
  })

  it('keeps who the take is from, with their newest photo, and never their id', async () => {
    const by = { id: 'user-1', name: 'Bo', photo: 'old' }
    state.saved.set('r', { take: 'Mine', by })
    authorNow.mockResolvedValue({ name: 'Bo', photo: 'new' })
    await publishIssue('r')
    const [issue] = await publicIssues()
    expect(issue.takeBy).toEqual({ name: 'Bo', photo: 'new' })
    expect(JSON.stringify(issue)).not.toContain('user-1')
    await unpublishIssue('r', true)
    expect(state.saved.get('r')).toEqual({ take: 'Mine', by, off: true, slug: 'roses' })
  })
})

describe('correcting an issue', () => {
  const edit = (patch: object = {}) =>
    IssueEditSchema.parse({
      headline: 'Tulips', intro: 'I', correction: 'It was tulips.', take: '',
      items: [{ from: 1, title: 'Two', what: 'Fixed', why: '', help: 'We help', helpPage: 'acme.example/new', sources: ['other.example/b'], picture: true }, { from: 0, title: 'One', what: 'W', why: 'Y', help: '', sources: ['https://news.example/a'], picture: true }],
      also: [], headlines: [{ title: 'A line' }], ...patch,
    })

  it('changes what readers see, but not its address, day or count', async () => {
    state.saved.set('r', { take: 'Mine' })
    await publishIssue('r', '2026-12-20T09:00:00.000Z')
    const result = await editIssue('r', edit(), null)
    const [issue] = await publicIssues()
    expect(result).toEqual({ editedAt: issue.editedAt })
    expect(issue).toMatchObject({ slug: 'roses', at: '2026-12-20T09:00:00.000Z', headline: 'Tulips', correction: 'It was tulips.', read: { count: 1, headlines: [{ title: 'A line' }] } })
    expect(issue).not.toHaveProperty('take')
    expect(issue.items).toEqual([
      { title: 'Two', what: 'Fixed', help: 'We help', helpPage: 'https://acme.example/new', sources: [{ url: 'https://other.example/b', label: 'other.example' }] },
      // Its picture stays with its story when the order changes
      { title: 'One', what: 'W', why: 'Y', picture: { kind: 'drawn', path: '/email-graphic/x.png', alt: 'A rose' }, sources: [{ url: 'https://news.example/a', label: 'news.example' }] },
    ])
  })

  it('refuses a change to a copy someone else has changed since', async () => {
    await publishIssue('r')
    await editIssue('r', edit(), null)
    expect(await editIssue('r', edit({ headline: 'Mine' }), null)).toBe('changed')
    expect(await live()).toEqual(['Tulips'])
  })

  it('only works on an issue the public can see', async () => {
    expect(await editIssue('r', edit(), null)).toBe('gone')
    await followBroadcast('r', cast('scheduled', '2026-12-25 09:00:00.000+00'))
    expect([await editIssue('r', edit(), null), await liveIssue('r')]).toEqual(['gone', null])
  })

  it('survives being taken off and put back, and being sent afterwards', async () => {
    await publishIssue('r', '2026-12-20T09:00:00.000Z')
    await editIssue('r', edit(), null)
    await unpublishIssue('r', true)
    expect(await live()).toEqual([])
    expect((await draftIssue('r'))?.headline).toBe('Tulips')
    await unpublishIssue('r', true)
    await publishByHand('r')
    expect((await publicIssues())[0]).toMatchObject({ headline: 'Tulips', at: '2026-12-20T09:00:00.000Z' })
    await publishIssue('r')
    expect(await live()).toEqual(['Tulips'])
  })

  it('needs a story, its words and real links', () => {
    const fails = (patch: object) => { try { edit(patch) } catch (e) { return (e as { issues: { message: string }[] }).issues[0].message } }
    expect(fails({ items: [] })).toMatch('Keep at least one story')
    expect(fails({ headline: ' ' })).toBe('Enter a headline.')
    expect(fails({ also: [{ text: 'A', sources: ['javascript:alert(1)'] }] })).toBe('Enter a full web address')
  })
})

describe('a page that is behind the newsletter', () => {
  const change = (patch: object) => Object.assign((state.run as { newsletter: object }).newsletter, patch)
  const newer = () => state.runs.unshift({ id: 'later', headline: 'Later', createdAt: new Date(NOW + 1) })

  it('says nothing while they match, or before the newsletter is on the page', async () => {
    expect(await pageBehind(false)).toBeNull()
    await publishIssue('r')
    expect(await pageBehind(false)).toBeNull()
  })

  it.each([['its words', () => change({ headline: 'Tulips' })], ['the order of its stories', () => change({ items: [story('Two', []), story('One', ['m1'])] })], ['the take', () => state.saved.set('r', { ...state.saved.get('r'), take: 'New' })]])('notices a change to %s, and a rebuild keeps its address and day', async (_what, makeChange) => {
    await publishIssue('r', '2026-12-20T09:00:00.000Z')
    makeChange()
    expect(await pageBehind(false)).toMatchObject({ changed: true, onPage: true, extra: [] })
    await rebuildPage(false)
    expect(await pageBehind(false)).toBeNull()
    expect((await publicIssues())[0]).toMatchObject({ slug: 'roses', at: '2026-12-20T09:00:00.000Z' })
  })

  it('keeps what readers were sent, and what was corrected by hand', async () => {
    await publishIssue('r')
    change({ headline: 'Tulips' })
    expect(await pageBehind(true)).toBeNull()
    await rebuildPage(true)
    expect(await live()).toEqual(['Roses'])
    const { page } = state.saved.get('r') as { page: object }
    state.saved.set('r', { page: { ...page, editedAt: '2026-12-24T09:00:00.000Z' } })
    expect(await pageBehind(false)).toBeNull()
  })

  it('takes off a newer issue that was never the newsletter, keeping its corrections', async () => {
    await publishIssue('r')
    const { page } = state.saved.get('r') as { page: object }
    newer()
    const later = { ...page, headline: 'Later', slug: 'later', editedAt: '2026-12-24T09:00:00.000Z' }
    state.saved.set('later', { page: later })
    expect(await pageBehind(true)).toEqual({ headline: 'Roses', changed: false, onPage: true, extra: [{ id: 'later', headline: 'Later' }] })
    await rebuildPage(true)
    expect(await live()).toEqual(['Roses'])
    expect(state.saved.get('later')).toEqual({ edited: later, slug: 'later' })
    expect(await pageBehind(true)).toBeNull()
    // Sent one day after all, it goes back on as it was corrected
    await followBroadcast('later', cast('sent', '2026-12-24 08:00:00.000+00'))
    expect((await publicIssues()).map((i) => i.headline)).toContain('Later')
  })

  it('never puts on a newsletter that has not been sent, and says nothing when it was taken off by hand', async () => {
    await publishIssue('r')
    const { page } = state.saved.get('r') as { page: object }
    newer()
    state.saved.set('later', { page })
    state.saved.set('r', { off: true })
    expect(await pageBehind(false)).toBeNull()
    state.saved.set('r', {})
    expect(await pageBehind(false)).toMatchObject({ onPage: false })
    await rebuildPage(false)
    expect(await live()).toEqual([])
  })
})

describe('following the email', () => {
  it('shows a scheduled issue only once its time has come', async () => {
    await followBroadcast('r', cast('scheduled', '2026-12-25 09:00:00.000+00'))
    expect(await live()).toEqual([])
    expect(await live(Date.parse('2026-12-25T09:00:01Z'))).toEqual(['Roses'])
    await followBroadcast('r', cast('scheduled', '2026-12-26 09:00:00.000+00'))
    expect(await live(Date.parse('2026-12-25T09:00:01Z'))).toEqual([])
  })

  it.each(['draft', 'canceled'])('takes it back when the send is cancelled (%s)', async (status) => {
    await followBroadcast('r', cast('scheduled', '2026-12-25 09:00:00.000+00'))
    await followBroadcast('r', cast(status))
    expect(await live(Date.parse('2027-01-01T00:00:00Z'))).toEqual([])
  })

  it('never shows a draft, but leaves one that a person put there', async () => {
    await followBroadcast('r', cast('draft'))
    expect(await live()).toEqual([])
    await publishIssue('r')
    await followBroadcast('r', cast('draft'))
    expect(await live()).toEqual(['Roses'])
  })

  it('adds one that was sent from Resend, and respects one taken off by hand', async () => {
    await followBroadcast('r', cast('sent', '2026-12-24 08:00:00.000+00'))
    expect((await publicIssues())[0].at).toBe('2026-12-24T08:00:00.000Z')
    await unpublishIssue('r', true)
    await followBroadcast('r', cast('sent', '2026-12-24 08:00:00.000+00'))
    expect(await live()).toEqual([])
  })

  it('shows a scheduled one that was sent early', async () => {
    await followBroadcast('r', cast('scheduled', '2026-12-30 09:00:00.000+00'))
    await followBroadcast('r', cast('sent', '2026-12-24 08:00:00.000+00'))
    expect(await live()).toEqual(['Roses'])
  })
})

describe('choosing an issue to look at', () => {
  it('leaves out a week without a topic, and says which were taken off', async () => {
    state.runs = [{ id: 'new', headline: 'Survey words', createdAt: new Date(NOW), unwritten: true }, { id: 'r', headline: 'Roses', createdAt: new Date(NOW - 1) }]
    state.saved.set('r', { off: true })
    expect(await listIssues()).toMatchObject([{ id: 'r', state: 'off', removed: true }])
  })

  it('starts with the one being worked on, then the newest weekly one', () => {
    const rows = [{ id: 'special', label: 'Q4' }, { id: 'b' }, { id: 'a' }].map((r) => ({ headline: '', date: '', state: 'off' as const, ...r }))
    expect(newestIssue(rows, 'a')?.id).toBe('a')
    expect(newestIssue(rows, null)?.id).toBe('b')
    expect(newestIssue(rows.slice(0, 1), 'gone')?.id).toBe('special')
    expect(newestIssue([], null)).toBeUndefined()
  })
})
