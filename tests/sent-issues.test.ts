import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'

const { articles } = vi.hoisted(() => ({ articles: { list: [] as object[] } }))
vi.mock('next/cache', () => ({ unstable_cache: (run: unknown) => run }))
vi.mock('@/lib/db', () => ({ db: { select: () => ({ from: () => ({ where: async () => [{ key: 'newsletter_segment_id', value: 'list' }] }) }) } }))
vi.mock('@/lib/article-store', async (original) => ({ ...(await original<object>()), allArticles: async () => articles.list }))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'news@acme.example' }) }))

import { getSent, listSent, withSubjects } from '@/lib/sent-issues'

let resend: ReturnType<typeof fakeResend>
const sent = (id: string, day: string, patch: object = {}) => ({ id, name: `Newsletter: ${id}`, status: 'sent', scheduled_at: null, sent_at: `2027-01-${day}T14:00:00Z`, subject: `Subject ${id}`, from: 'Acme', segment_id: 'list', html: '<p>Hi {{{contact.first_name|there}}} <a href="{{{RESEND_UNSUBSCRIBE_URL}}}">Leave</a></p>', ...patch })

beforeEach(() => {
  articles.list = []
  resend = fakeResend()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, undefined)
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } })
  })
  return () => vi.unstubAllGlobals()
})

describe('what was sent', () => {
  it('has surveys and articles, newest first, with the subject readers saw', async () => {
    articles.list = [{ id: 'x', label: 'Q4 trends', broadcastId: 'special' }, { id: 'w', broadcastId: 'older' }]
    resend.state.broadcasts.push(sent('older', '05'), sent('special', '20'), sent('old-list', '12', { segment_id: 'before' }), sent('waiting', '01', { status: 'draft', sent_at: null }), sent('later', '01', { status: 'scheduled', sent_at: null }), sent('on-its-way', '01', { status: 'queued', sent_at: null }))
    const rows = await withSubjects(await listSent())
    expect(rows.map((r) => r.number)).toEqual([4, 3, 2, 1])
    expect(rows.map((r) => [r.id, r.subject, r.label])).toEqual([
      ['on-its-way', 'on-its-way', undefined],
      ['special', 'Subject special', 'Q4 trends'],
      ['old-list', 'Subject old-list', undefined],
      ['older', 'Subject older', undefined],
    ])
  })

  it("leaves out the company's other emails, also when asked for one by its address", async () => {
    resend.state.broadcasts.push(sent('launch', '05', { name: 'Product launch', segment_id: 'customers' }))
    expect(await listSent()).toEqual([])
    expect(await getSent('launch')).toBeNull()
  })

  it('reads past the first hundred', async () => {
    for (let i = 0; i < 130; i++) resend.state.broadcasts.push(sent(`n${i}`, '05'))
    expect(await listSent()).toHaveLength(130)
  })

  it('keeps an article whose email was deleted in Resend, but not one that never went out', async () => {
    articles.list = [
      { id: 'x', label: 'Q4 trends', broadcastId: 'gone', sentAt: '2027-01-08T00:00:00Z', issue: { headline: 'Rates are up' } },
      { id: 'y', label: 'Draft', broadcastId: 'gone-too' },
    ]
    expect(await withSubjects(await listSent())).toMatchObject([{ only: 'x', subject: 'Rates are up', label: 'Q4 trends' }])
  })

  it('shows one as a reader without a name got it', async () => {
    resend.state.broadcasts.push(sent('a', '05'))
    expect(await getSent('a')).toMatchObject({ subject: 'Subject a', html: '<p>Hi there <a href="#">Leave</a></p>' })
  })
})
