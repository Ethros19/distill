import { beforeEach, describe, expect, it, vi } from 'vitest'

const { authorNow, state } = vi.hoisted(() => ({ authorNow: vi.fn(), state: { saved: new Map<string, Record<string, unknown>>(), run: null as unknown, articles: [] as unknown[] } }))

vi.mock('@/lib/page-store', () => ({
  getPage: async () => ({}),
  photoVersion: async () => null,
  getSavedIssue: async (id: string) => state.saved.get(id) ?? {},
  saveIssue: async (id: string, issue: Record<string, unknown>) => void state.saved.set(id, JSON.parse(JSON.stringify(issue))),
  allSavedIssues: async () => state.saved,
}))
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => (state.run ? [state.run] : []), orderBy: async () => state.articles }) }) }) },
}))
vi.mock('@/lib/people', () => ({ authorNow }))
vi.mock('@/lib/story-pictures', () => ({
  storyExtras: async () => [{ picture: { kind: 'drawn', src: '/email-graphic/x.png', alt: 'A rose' } }, { page: 'https://acme.example/how' }],
}))
const design = { stories: 2, why: true, help: true, sources: true, also: true }
vi.mock('@/lib/weekly-email', () => ({
  getEmailDesign: async () => ({ newsletter: design }),
  getEmailBrand: async () => ({}),
  publicLinks: async () => new Map([['m1', { url: 'https://news.example/a', label: 'news.example' }]]),
}))

import { followBroadcast, publicIssues, publishByHand, publishIssue, unpublishIssue } from '@/lib/issues'

const story = (title: string, market: string[], help?: string) => ({ title, what: 'W', why: 'Y', market, ...(help ? { help, helpFrom: ['Secret: feature'] } : {}) })
const NOW = Date.parse('2026-12-24T09:00:00Z')
const cast = (status: string, at: string | null = null) => ({ status, scheduled_at: status === 'scheduled' ? at : null, sent_at: status === 'sent' ? at : null })
const live = async (now = NOW) => (await publicIssues(now)).map((i) => i.headline)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  state.saved.clear()
  Object.assign(design, { stories: 2, help: true })
  state.articles = [{ id: 'm1', title: 'A published headline', stream: null, feedUrl: 'https://news.example/a' }]
  state.run = { id: 'r', newsletter: { headline: 'Roses', intro: 'I', items: [story('One', ['m1', 'private']), story('Two', [], 'We help'), story('Three', [])], also: [] } }
  return () => vi.useRealTimers()
})

describe('publishing an issue', () => {
  it('keeps what readers of the email got, and nothing else', async () => {
    state.saved.set('r', { take: 'Mine' })
    await publishIssue('r')
    const [issue] = await publicIssues()
    expect(issue).toMatchObject({ slug: '2026-12-24-roses', take: 'Mine', read: { count: 1 } })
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
    expect((await publicIssues())[0]).toMatchObject({ at: '2026-12-14T07:00:00.000Z', slug: '2026-12-14-roses' })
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
    expect((await publicIssues())[0]).toMatchObject({ slug: '2026-12-20-roses', take: 'Mine' })
    await unpublishIssue('r', true)
    expect([await live(), state.saved.get('r')]).toEqual([[], { take: 'Mine', off: true }])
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
    expect(state.saved.get('r')).toEqual({ take: 'Mine', by, off: true })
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
