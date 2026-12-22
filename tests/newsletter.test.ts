import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'

const { store, people, letter } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  people: { list: [] as { email: string; edition: string; active: boolean }[] },
  letter: { subject: 'Weekly: H', html: '<p>Hi {{{contact.email}}}</p><a href="%%UNSUBSCRIBE%%">Unsubscribe</a>', fromName: 'Acme', replyTo: 'hi@acme.example' },
}))

vi.mock('drizzle-orm', async (original) => ({ ...(await original<object>()), inArray: (_column: unknown, values: string[]) => values }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (keys: string[]) => keys.flatMap((key) => (store.has(key) ? [{ key, value: store.get(key) }] : [])),
        innerJoin: () => ({ where: async () => [{ email: 'admin@acme.example' }] }),
      }),
    }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'Distill <news@acme.example>' }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))
vi.mock('@/lib/subscribers', () => ({ listSubscribers: async () => people.list }))
vi.mock('@/lib/weekly-email', () => ({ buildLetters: vi.fn(), getEmailDesign: async () => ({ newsletter: { name: 'The Weekly' } }) }))

import { approveDraft, chooseList, getReview, prepareNewsletter, updateReader } from '@/lib/newsletter'
import type { Synthesis } from '@/lib/schema'

let resend: ReturnType<typeof fakeResend>
const run = (id = 'run-1') => ({ id }) as Synthesis
const prepare = (id?: string) => prepareNewsletter(run(id), letter, 'https://distill.example')
const version = async () => (await getReview()).draft!.version

beforeEach(() => {
  resend = fakeResend()
  store.clear()
  people.list = [
    { email: 'news@acme.example', edition: 'newsletter', active: true },
    { email: 'both@acme.example', edition: 'both', active: true },
    { email: 'signals@acme.example', edition: 'signals', active: true },
    { email: 'off@acme.example', edition: 'newsletter', active: false },
  ]
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(init.body as string) : undefined)
    return new Response(JSON.stringify(json), { status })
  })
})

describe('after the weekly run', () => {
  it('makes a draft and tells the admins, but sends nobody the newsletter', async () => {
    expect(await prepare()).toEqual({ status: 'ready' })
    expect(resend.state.sent).toEqual([])
    expect(resend.state.calls.some((c) => c.endsWith('/send'))).toBe(false)
    expect(resend.state.emails.map((e) => [e.to, e.subject])).toEqual([['admin@acme.example', 'Ready to review: Weekly: H']])
    expect(resend.state.emails[0].html).toContain('https://distill.example/dashboard/settings/newsletter')

    const [draft] = resend.state.broadcasts
    expect(draft).toMatchObject({ status: 'draft', subject: 'Weekly: H', from: '"Acme" <news@acme.example>', reply_to: ['hi@acme.example'], topic_id: resend.state.topics[0].id })
    expect(draft).not.toHaveProperty('send', true)
    // Resend's own unsubscribe link, and nothing else it would fill in
    expect(draft.html).toContain('href="{{{RESEND_UNSUBSCRIBE_URL}}}"')
    expect(draft.html).not.toContain('{{{contact')
    expect(resend.state.topics[0]).toMatchObject({ name: 'The Weekly', visibility: 'public', default_subscription: 'opt_in' })
  })

  it('puts only newsletter readers on the list', async () => {
    await prepare()
    expect(resend.state.contacts.map((c) => c.email)).toEqual(['news@acme.example', 'both@acme.example'])
  })

  it('makes a new draft each week and reuses the list', async () => {
    await prepare()
    await prepare('run-2')
    expect([resend.state.broadcasts.length, resend.state.segments.length, resend.state.topics.length]).toEqual([2, 1, 1])
  })

  it('leaves a company alone that has never used the newsletter', async () => {
    people.list = people.list.filter((p) => p.edition === 'signals')
    expect(await prepare()).toEqual({ status: 'off' })
    expect(resend.state.calls).toEqual([])
  })

  it('tells the admins what to do when the key can only send', async () => {
    resend.state.restricted = true
    expect(await prepare()).toMatchObject({ status: 'failed', error: expect.stringContaining('Full access') })
    expect(resend.state.emails[0].html).toContain('Full access')
  })

  it('suggests an existing list when Resend allows no more', async () => {
    resend.state.segments.push({ id: 'old', name: 'Test' })
    resend.state.segmentLimit = 1
    expect(await prepare()).toMatchObject({ status: 'failed', error: expect.stringContaining('existing Resend lists') })
    await chooseList('old')
    expect(await prepare()).toEqual({ status: 'ready' })
    expect(resend.state.broadcasts[0].segment_id).toBe('old')
  })
})

describe('approving', () => {
  it('sends the version that was read, once', async () => {
    await prepare()
    const read = await version()
    await approveDraft(read)
    expect(resend.state.sent).toEqual([{ id: resend.state.broadcasts[0].id, to: ['news@acme.example', 'both@acme.example'] }])
    await expect(approveDraft(read)).rejects.toThrow('already been sent')
    expect(resend.state.sent).toHaveLength(1)
  })

  it('schedules', async () => {
    await prepare()
    await approveDraft(await version(), '2030-01-01T09:00:00.000Z')
    expect(resend.state.broadcasts[0]).toMatchObject({ status: 'scheduled', scheduled_at: '2030-01-01T09:00:00.000Z' })
  })

  it.each([
    ['the text changed', { html: '<p>Other</p>' }, 'changed after you opened'],
    ['it points at another list', { segment_id: 'customers' }, 'changed after you opened'],
  ])('refuses when %s after it was read', async (_name, change, message) => {
    await prepare()
    const read = await version()
    Object.assign(resend.state.broadcasts[0], change)
    await expect(approveDraft(read)).rejects.toThrow(message)
    expect(resend.state.sent).toEqual([])
  })

  it('refuses a draft on another list even when that is the version read', async () => {
    await prepare()
    Object.assign(resend.state.broadcasts[0], { segment_id: 'customers' })
    expect((await getReview()).draft!.ownList).toBe(false)
    await expect(approveDraft(await version())).rejects.toThrow('different list')
    expect(resend.state.sent).toEqual([])
  })

  it('leaves out someone turned off since the draft, and refuses an empty list', async () => {
    await prepare()
    people.list[0].active = false
    people.list[1].edition = 'signals'
    await expect(approveDraft(await version())).rejects.toThrow('Nobody is on the list')
    expect(resend.state.sent).toEqual([])
  })
})

describe('the list', () => {
  it('follows changes on the People page, and leaves people added in Resend', async () => {
    await prepare()
    const [segment] = resend.state.segments
    resend.state.contacts.push({ id: 'x', email: 'own@customer.example', unsubscribed: false, segments: [segment.id] })
    people.list[0].active = false
    expect(await updateReader('News@acme.example')).toBe(true)
    await updateReader('both@acme.example', { removing: true })
    await updateReader('signals@acme.example')
    const on = resend.state.contacts.filter((c) => c.segments.includes(segment.id)).map((c) => c.email)
    expect(on).toEqual(['own@customer.example'])
  })

  it('never signs someone up again who unsubscribed in Resend', async () => {
    await prepare()
    resend.state.contacts[0].unsubscribed = true
    await updateReader('news@acme.example')
    await prepare('run-2')
    expect(resend.state.contacts[0].unsubscribed).toBe(true)
    expect(await getReview()).toMatchObject({ readers: 1, unsubscribed: 1 })
  })

  it('counts everyone on a long list', async () => {
    await prepare()
    const [segment] = resend.state.segments
    for (let n = 0; n < 230; n++) resend.state.contacts.push({ id: `n${n}`, email: `p${n}@x.example`, unsubscribed: false, segments: [segment.id] })
    expect((await getReview()).readers).toBe(232)
  })

  it('says when Resend could not be told', async () => {
    await prepare()
    resend.state.restricted = true
    expect(await updateReader('news@acme.example')).toBe(false)
  })
})
