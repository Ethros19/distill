import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeResend } from './helpers/fake-resend'

const { getPerson, renamePerson, store, letter, saved, writeNewsletter, issue, publishIssue, followBroadcast, rebuildPage } = vi.hoisted(() => ({
  issue: { saved: {} as { take?: string; by?: object; off?: boolean; page?: object }, address: null as string | null },
  getPerson: vi.fn(),
  renamePerson: vi.fn(),
  publishIssue: vi.fn(),
  followBroadcast: vi.fn(),
  rebuildPage: vi.fn(),
  saved: [] as unknown[],
  writeNewsletter: vi.fn(),
  store: new Map<string, string>(),
  letter: { subject: 'Weekly: H', html: '<p>Hello %%FIRST_NAME%%! {{{contact.email}}}</p><a href="%%UNSUBSCRIBE%%">Unsubscribe</a>', fromName: 'Acme', replyTo: 'hi@acme.example' },
}))

vi.mock('drizzle-orm', async (original) => ({ ...(await original<object>()), inArray: (_column: unknown, values: string[]) => values, eq: (_column: unknown, id: string) => ({ id }) }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (keys: unknown) => Array.isArray(keys) ? Promise.resolve(keys.flatMap((key) => (store.has(key) ? [{ key, value: store.get(key) }] : []))) : { orderBy: () => ({ limit: async () => [{ id: 'run-1', overview: {} }] }), limit: async () => [keys] },
        innerJoin: () => ({ where: async () => [{ email: 'admin@acme.example' }] }),
      }),
    }),
    update: () => ({ set: (value: unknown) => ({ where: async () => void saved.push(value) }) }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: async () => ({ apiKey: 're_test', from: 'Distill <news@acme.example>' }) }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }), publicAbout: () => 'Acme' }))
vi.mock('@/lib/issues', () => ({ publishIssue, followBroadcast, rebuildPage }))
vi.mock('@/lib/page-store', () => ({ DRAFT: 'newsletter_draft', getPage: async () => ({ covers: 'gardens' }), getSavedIssue: async () => issue.saved, saveIssue: async (_id: string, next: object) => void (issue.saved = next) }))
vi.mock('@/lib/people', () => ({ getPerson, renamePerson }))
vi.mock('@/lib/overview', () => ({ writeNewsletter, withEarlier: (overview: object) => overview }))
vi.mock('@/lib/earlier-news', () => ({ earlierNews: async () => null }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({}) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/strategy-settings', () => ({ getStrategy: async () => 'Be direct' }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => 'British' }))
vi.mock('@/lib/weekly-email', () => ({ buildLetters: async () => ({ newsletter: { ...letter, subject: 'Rewritten' } }), pageOf: async () => issue.address, getEmailDesign: async () => ({ newsletter: { every: 1, start: '', name: 'The Weekly' } }) }))

import { addReaders, approveDraft, canRewriteLatest, chooseList, getReview, joinList, matchPage, prepareNewsletter, removeReader, renameReader, rewriteLatest, saveTake, syncPage, testDraft } from '@/lib/newsletter'
import type { Synthesis } from '@/lib/schema'

let resend: ReturnType<typeof fakeResend>
const run = (id = 'run-1') => ({ id }) as Synthesis
const at = (...emails: string[]) => emails.map((email) => ({ email }))
const READERS = at('news@acme.example', 'both@acme.example')
const prepare = (id?: string) => prepareNewsletter(run(id), letter, 'https://distill.example')
const version = async () => (await getReview()).draft!.version

beforeEach(() => {
  resend = fakeResend()
  store.clear()
  saved.length = 0
  issue.saved = {}
  issue.address = null
  publishIssue.mockReset().mockImplementation(async () => {
    issue.saved = { ...issue.saved, page: {} }
    return true
  })
  followBroadcast.mockReset().mockResolvedValue(undefined)
  writeNewsletter.mockReset().mockResolvedValue({ headline: 'New' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { status, json } = resend.handle(init.method ?? 'GET', url, init.body ? JSON.parse(init.body as string) : undefined)
    return new Response(JSON.stringify(json), { status })
  })
})

describe('a test of the draft', () => {
  const test = (...to: string[]) => testDraft(to, 'https://distill.example')

  it('is the draft as it is in Resend, to those addresses only, with the blanks filled in', async () => {
    await addReaders(READERS)
    await prepare()
    resend.state.emails.length = 0
    resend.state.broadcasts[0].subject = 'Changed in Resend'
    expect(await test('Me@acme.example', 'me@acme.example')).toBe(1)
    expect(resend.state.emails).toEqual([expect.objectContaining({ to: 'me@acme.example', subject: '[Test] Changed in Resend', from: '"Acme" <news@acme.example>' })])
    expect(resend.state.emails[0].html).toContain('Hello there!')
    expect(resend.state.emails[0].html).toContain('href="https://distill.example/unsubscribe"')
    expect(resend.state.sent).toEqual([])
    expect((await getReview()).draft!.status).toBe('draft')
  })

  it('needs a draft', async () => expect(test('me@acme.example')).rejects.toThrow('Create a draft first'))
})

describe('after the weekly run', () => {
  beforeEach(() => addReaders(READERS))

  it('makes a draft and tells the admins, but sends nobody the newsletter', async () => {
    expect(await prepare()).toEqual({ status: 'ready' })
    expect(resend.state.sent).toEqual([])
    expect(resend.state.calls.some((c) => c.endsWith('/send'))).toBe(false)
    expect(resend.state.emails.map((e) => [e.to, e.subject])).toEqual([['admin@acme.example', 'Ready to review: Weekly: H']])
    expect(resend.state.emails[0].html).toContain('https://distill.example/dashboard/publish')

    const [draft] = resend.state.broadcasts
    expect(draft).toMatchObject({ status: 'draft', subject: 'Weekly: H', from: '"Acme" <news@acme.example>', reply_to: ['hi@acme.example'], topic_id: resend.state.topics[0].id })
    expect(draft).not.toHaveProperty('send', true)
    // Resend's own unsubscribe link, and nothing else it would fill in
    expect(draft.html).toContain('href="{{{RESEND_UNSUBSCRIBE_URL}}}"')
    expect(draft.html).toContain('Hello {{{contact.first_name|there}}}!')
    expect(draft.html).not.toContain('{{{contact.email')
    expect((await getReview()).draft!.html).toContain('Hello there!')
    expect(resend.state.topics[0]).toMatchObject({ name: 'The Weekly', visibility: 'public', default_subscription: 'opt_in' })
  })

  it('fits a long headline into what Resend allows', async () => {
    const long = { ...letter, subject: 'A long headline that goes on and on, '.repeat(5) }
    expect(await prepareNewsletter(run(), long, 'https://distill.example')).toEqual({ status: 'ready' })
    expect(resend.state.broadcasts[0].subject).toBe(long.subject)
  })

  it('remembers which stories the draft has, also after an update', async () => {
    const withStories = (...written: number[]) => ({ id: 'run-1', overview: { newsletter: { items: written.map((n) => ({ written: n })) } } }) as unknown as Synthesis
    await prepareNewsletter(withStories(1, 2, 3), letter, 'https://distill.example')
    expect(JSON.parse(store.get('newsletter_draft')!).stories).toEqual([1, 2, 3])
    await prepareNewsletter(withStories(3, 1), letter, 'https://distill.example')
    expect(JSON.parse(store.get('newsletter_draft')!)).toMatchObject({ broadcastId: resend.state.broadcasts[0].id, stories: [3, 1] })
  })

  it('makes a new draft each week and reuses the list', async () => {
    await prepare()
    await prepare('run-2')
    expect([resend.state.broadcasts.length, resend.state.segments.length, resend.state.topics.length]).toEqual([2, 1, 1])
  })

  it('leaves a company alone that has never used the newsletter', async () => {
    store.clear()
    resend.state.calls = []
    expect(await prepare()).toEqual({ status: 'off' })
    expect(resend.state.calls).toEqual([])
  })

  it('tells the admins what to do when the key can only send', async () => {
    resend.state.restricted = true
    expect(await prepare()).toMatchObject({ status: 'failed', error: expect.stringContaining('Full access') })
    expect(resend.state.emails[0].html).toContain('Full access')
  })

  it('suggests an existing list when Resend allows no more', async () => {
    // The list Distill used was deleted, and another took its place
    resend.state.segments = [{ id: 'old', name: 'Test' }]
    resend.state.segmentLimit = 1
    expect(await prepare()).toMatchObject({ status: 'failed', error: expect.stringContaining('existing Resend lists') })
    await chooseList('old')
    expect(await prepare()).toEqual({ status: 'ready' })
    expect(resend.state.broadcasts[0].segment_id).toBe('old')
  })
})

describe('approving', () => {
  beforeEach(() => addReaders(READERS))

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

  it('leaves out someone removed since the draft, and refuses an empty list', async () => {
    await prepare()
    await removeReader('news@acme.example')
    await removeReader('Both@acme.example')
    await expect(approveDraft(await version())).rejects.toThrow('Nobody is on the list')
    expect(resend.state.sent).toEqual([])
  })
})

describe('the public page', () => {
  beforeEach(() => addReaders(READERS))

  it('gets the issue when it is sent, and at the set time when it is scheduled', async () => {
    await prepare()
    expect(publishIssue).not.toHaveBeenCalled()
    await approveDraft(await version(), '2030-01-01T09:00:00Z')
    expect(publishIssue.mock.calls).toEqual([['run-1', '2030-01-01T09:00:00.000Z', true]])
    issue.saved = {}
    await prepare('run-2')
    await approveDraft(await version())
    // Until Resend says that it went out, it can come off again
    expect(publishIssue.mock.calls[1]).toEqual(['run-2', expect.stringMatching(/^2/), true])
  })

  it('does not get one that was refused or taken off by hand', async () => {
    await prepare()
    await expect(approveDraft('0'.repeat(64))).rejects.toThrow('changed')
    issue.saved = { off: true }
    await approveDraft(await version())
    expect(publishIssue).not.toHaveBeenCalled()
  })

  it('never makes a send that worked look like it failed', async () => {
    await prepare()
    publishIssue.mockRejectedValue(new Error('database down'))
    await approveDraft(await version())
    expect(resend.state.sent).toHaveLength(1)
  })

  describe('when the email leads to it', () => {
    const ADDRESS = 'https://acme.example/news/h'
    const PAST = '2030-01-01T09:00:00Z'
    const leading = async () => {
      issue.address = ADDRESS
      await prepareNewsletter({ id: 'run-1', overview: { newsletter: { items: [], headline: 'H' } } } as unknown as Synthesis, { ...letter, address: ADDRESS }, 'https://distill.example')
    }
    // The database gives back a run without its newsletter, so its version is the one without an address
    const same = () => store.set('newsletter_draft', JSON.stringify({ ...JSON.parse(store.get('newsletter_draft')!), version: 'survey' }))

    it('is there before the email goes', async () => {
      await leading()
      same()
      publishIssue.mockImplementation(async () => {
        expect(resend.state.sent).toEqual([])
        issue.saved = { page: {} }
        return true
      })
      await approveDraft(await version(), PAST)
      expect(publishIssue).toHaveBeenCalledTimes(1)
      expect(resend.state.sent).toHaveLength(1)
    })

    it.each([['cannot be made', () => publishIssue.mockRejectedValue(new Error('database down'))], ['has nothing to show', () => publishIssue.mockResolvedValue(false)]])('stops the email when the page %s', async (_why, breaks) => {
      await leading()
      same()
      breaks()
      issue.saved = { take: 'Mine' }
      await expect(approveDraft(await version(), PAST)).rejects.toThrow("the email wasn't sent")
      expect([resend.state.sent, issue.saved]).toEqual([[], { take: 'Mine' }])
    })

    it('refuses a draft that lists other stories than the page will have', async () => {
      await leading()
      store.set('newsletter_draft', JSON.stringify({ ...JSON.parse(store.get('newsletter_draft')!), version: 'survey', stories: [2, 1] }))
      await expect(approveDraft(await version(), PAST)).rejects.toThrow('before your latest changes')
      expect(resend.state.sent).toEqual([])
    })

    it('refuses a draft that leads somewhere else than the page is now', async () => {
      await leading()
      expect(JSON.parse(store.get('newsletter_draft')!)).toMatchObject({ version: `survey ${ADDRESS}`, address: ADDRESS })
      await expect(approveDraft(await version())).rejects.toThrow('before your latest changes')
      expect((await getReview()).draft!.address).toBe(ADDRESS)
      expect([publishIssue.mock.calls, resend.state.sent]).toEqual([[], []])
    })
  })

  it('comes off again when Resend refuses the email, but not when nobody can say', async () => {
    await prepare()
    const seen = await version()
    const { handle } = resend
    const failing = (gone: boolean) => {
      let failed = false
      resend.handle = (method, url, body) => {
        if (method === 'POST' && url.endsWith('/send')) failed = true
        else if (!(failed && gone)) return handle(method, url, body)
        return { status: 422, json: { name: 'validation_error', message: 'No' } }
      }
    }
    issue.saved = { take: 'Mine' }
    failing(false)
    await expect(approveDraft(seen, '2030-01-01T09:00:00Z')).rejects.toThrow()
    expect(issue.saved).toEqual({ take: 'Mine' })
    failing(true)
    await expect(approveDraft(seen, '2030-01-01T09:00:00Z')).rejects.toThrow()
    expect(issue.saved).toEqual({ take: 'Mine', page: {} })
  })

  it('says so when someone else scheduled it a moment earlier, and follows their time', async () => {
    await prepare()
    const seen = await version()
    const { handle } = resend
    const THEIRS = '2030-01-01T09:00:00Z'
    resend.handle = (method, url, body) => {
      if (method !== 'POST' || !url.endsWith('/send')) return handle(method, url, body)
      Object.assign(resend.state.broadcasts[0], { status: 'scheduled', scheduled_at: THEIRS })
      return { status: 422, json: { name: 'validation_error', message: 'Already scheduled' } }
    }
    await expect(approveDraft(seen)).rejects.toThrow('already been sent or scheduled')
    expect(followBroadcast).toHaveBeenLastCalledWith('run-1', expect.objectContaining({ status: 'scheduled', scheduled_at: THEIRS }))
    // The same time is an answer that got lost on the way
    Object.assign(resend.state.broadcasts[0], { status: 'draft', scheduled_at: null })
    await expect(approveDraft(seen, THEIRS)).resolves.toBeUndefined()
  })

  it('goes back on when someone who looked at the draft took it off while it was sent', async () => {
    await prepare()
    const seen = await version()
    const { handle } = resend
    resend.handle = (method, url, body) => {
      if (method === 'POST' && url.endsWith('/send')) issue.saved = {}
      return handle(method, url, body)
    }
    await approveDraft(seen)
    expect(issue.saved).toHaveProperty('page')
  })

  it('hears about what happened in Resend itself', async () => {
    await syncPage()
    expect(followBroadcast).not.toHaveBeenCalled()
    await prepare()
    Object.assign(resend.state.broadcasts[0], { status: 'sent' })
    await syncPage()
    expect(followBroadcast).toHaveBeenCalledWith('run-1', expect.objectContaining({ status: 'sent' }))
  })

  it('does not go up when its email was deleted in Resend before its time', async () => {
    await prepare()
    resend.state.broadcasts.length = 0
    issue.saved = { page: { at: '2020-01-01T09:00:00Z', scheduled: true } }
    await syncPage()
    // It may have been sent
    expect(followBroadcast).not.toHaveBeenCalled()
    issue.saved = { page: { at: '2090-01-01T09:00:00Z', scheduled: true } }
    for (const look of [syncPage, getReview]) {
      followBroadcast.mockClear()
      await look()
      expect(followBroadcast).toHaveBeenCalledWith('run-1', expect.objectContaining({ status: 'canceled' }))
    }
  })

  it('treats an email that Resend no longer has as sent, so a rebuild cannot change it', async () => {
    await matchPage()
    expect(rebuildPage).toHaveBeenLastCalledWith(false)
    await prepare()
    await matchPage()
    expect(rebuildPage).toHaveBeenLastCalledWith(false)
    resend.state.broadcasts.length = 0
    await matchPage()
    expect(rebuildPage).toHaveBeenLastCalledWith(true)
  })
})

describe('your take', () => {
  it('goes into the draft, and can come out again', async () => {
    await addReaders(READERS)
    await prepare()
    await saveTake('I disagree.', 'https://distill.example')
    expect(issue.saved.take).toBe('I disagree.')
    expect((await getReview()).draft!.take).toBe('I disagree.')
    expect(resend.state.broadcasts.map((b) => [b.subject, b.status])).toEqual([['Rewritten', 'draft']])
    await saveTake('', 'https://distill.example')
    expect(issue.saved.take).toBeUndefined()
    expect(resend.state.sent).toEqual([])
  })

  it('is from the person chosen, and gives a name to someone without one', async () => {
    await addReaders(READERS)
    await prepare()
    const save = (id: string, name = '', take = 'Mine') => saveTake(take, 'https://distill.example', { id, name })
    getPerson.mockResolvedValueOnce({ name: 'Bo', photo: 'p' })
    await save('bo', 'Ignored')
    expect(issue.saved.by).toEqual({ id: 'bo', name: 'Bo', photo: 'p' })
    expect((await getReview()).draft!.takeBy).toEqual({ id: 'bo', name: 'Bo' })
    expect(renamePerson).not.toHaveBeenCalled()

    getPerson.mockResolvedValue({ name: '', photo: null })
    await expect(save('cy')).rejects.toThrow('Enter the name')
    await save('cy', 'Cy')
    expect(renamePerson).toHaveBeenCalledWith('cy', 'Cy')
    expect(issue.saved.by).toEqual({ id: 'cy', name: 'Cy' })

    // Removed since: their own words stay theirs, but they can't be given new ones
    getPerson.mockResolvedValue(null)
    await save('cy')
    expect(issue.saved.by).toEqual({ id: 'cy', name: 'Cy' })
    await expect(save('gone')).rejects.toThrow('removed from Distill')
    await save('cy', '', '')
    expect(issue.saved).toMatchObject({ take: undefined, by: undefined })
  })

  it('belongs to the week being reviewed, not to a newer one', async () => {
    await addReaders(READERS)
    await expect(saveTake('Early', 'https://distill.example')).rejects.toThrow("isn't a draft")
    await prepare('run-0')
    await saveTake('Mine', 'https://distill.example')
    expect(JSON.parse(store.get('newsletter_draft')!).synthesisId).toBe('run-0')
  })

  it('cannot change once the newsletter is out', async () => {
    await addReaders(READERS)
    await prepare()
    await approveDraft(await version())
    await expect(saveTake('Late', 'https://distill.example')).rejects.toThrow('already been sent')
    expect(issue.saved.take).toBeUndefined()
  })
})

describe('signing up on the page', () => {
  it('adds someone new, and brings back someone who had left this newsletter', async () => {
    expect(await joinList('new@x.example')).toBe('joined')
    expect(resend.state.contacts[0]).toMatchObject({ email: 'new@x.example', segments: [resend.state.segments[0].id] })
    expect(resend.state.subscriptions).toEqual([{ email: 'new@x.example', topics: [{ id: resend.state.topics[0].id, subscription: 'opt_in' }] }])
  })

  it('saves the first name they gave, and keeps the one Resend has when they gave none', async () => {
    await joinList('new@x.example', 'Ana')
    await joinList('new@x.example')
    const [ana] = (await getReview()).readers
    expect(ana).toMatchObject({ email: 'new@x.example', firstName: 'Ana' })
  })

  it('leaves someone alone who unsubscribed from everything', async () => {
    resend.state.contacts.push({ id: 'c', email: 'left@x.example', unsubscribed: true, segments: [] })
    expect(await joinList('left@x.example')).toBe('left')
    expect([resend.state.contacts[0].unsubscribed, resend.state.contacts[0].segments, resend.state.subscriptions]).toEqual([true, [], []])
  })
})

describe('rewriting with a new strategy', () => {
  const rewrite = () => rewriteLatest('https://distill.example')

  it('is offered until the newsletter goes out, and when Resend cannot be asked', async () => {
    expect(await canRewriteLatest()).toBe(true)
    await addReaders(READERS)
    await prepare()
    expect(await canRewriteLatest()).toBe(true)
    await approveDraft(await version())
    expect(await canRewriteLatest()).toBe(false)
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ name: 'application_error', message: 'down' }), { status: 500 }))
    expect(await canRewriteLatest()).toBe(true)
  })

  it('replaces the draft that is waiting, and sends nothing', async () => {
    await addReaders(READERS)
    await prepare()
    await rewrite()
    expect(writeNewsletter.mock.calls[0][2]).toEqual({ strategy: 'Be direct', wording: 'British', covers: 'gardens' })
    expect(saved).toHaveLength(1)
    expect(resend.state.broadcasts.map((b) => [b.subject, b.status])).toEqual([['Rewritten', 'draft']])
    expect(resend.state.sent).toEqual([])
  })

  it('leaves one that went out as it was', async () => {
    await addReaders(READERS)
    await prepare()
    await approveDraft(await version())
    await expect(rewrite()).rejects.toThrow('already been sent')
    expect([writeNewsletter.mock.calls.length, saved.length]).toEqual([0, 0])
  })

  it('keeps the old one when the AI fails', async () => {
    await addReaders(READERS)
    await prepare()
    writeNewsletter.mockRejectedValue(new Error('down'))
    await expect(rewrite()).rejects.toThrow('down')
    expect([saved.length, resend.state.broadcasts[0].subject]).toEqual([0, 'Weekly: H'])
  })

  it('works for a company that has no list in Resend', async () => {
    resend.state.calls = []
    await rewrite()
    expect([saved.length, resend.state.calls]).toEqual([1, []])
  })
})

describe('the list', () => {
  const on = () => resend.state.contacts.filter((c) => c.segments.includes(resend.state.segments[0].id)).map((c) => c.email)

  it('is made on first use, and takes each person once', async () => {
    await addReaders(at('A@acme.example', 'a@acme.example', 'b@acme.example'))
    await addReaders(at('a@acme.example'))
    expect(resend.state.segments).toHaveLength(1)
    expect(on()).toEqual(['a@acme.example', 'b@acme.example'])
  })

  it('keeps names, and changes nothing else about the person', async () => {
    await addReaders([{ email: 'miles@x.example', firstName: 'Miles', lastName: 'Lee' }])
    resend.state.contacts[0].unsubscribed = true
    // Added again without a name
    await addReaders(at('miles@x.example'))
    expect(resend.state.contacts[0]).toMatchObject({ first_name: 'Miles', last_name: 'Lee', unsubscribed: true })
    // Added again with one
    await addReaders([{ email: 'miles@x.example', firstName: 'Myles', lastName: '' }])
    expect(resend.state.contacts[0]).toMatchObject({ first_name: 'Myles', last_name: 'Lee', unsubscribed: true })
    await renameReader({ email: 'Miles@x.example', firstName: 'Miles', lastName: '' })
    expect((await getReview()).readers).toEqual([{ email: 'miles@x.example', firstName: 'Miles', lastName: '', unsubscribed: true }])
    await expect(renameReader({ email: 'gone@x.example', firstName: 'G' })).rejects.toThrow('no longer in Resend')
  })

  it('takes someone off without touching the other lists they are on', async () => {
    await addReaders(READERS)
    resend.state.contacts[0].segments.push('customers')
    await removeReader('news@acme.example')
    expect(on()).toEqual(['both@acme.example'])
    expect(resend.state.contacts[0].segments).toEqual(['customers'])
    await removeReader('stranger@acme.example')
  })

  it('never signs someone up again who unsubscribed in Resend', async () => {
    await addReaders(READERS)
    resend.state.contacts[0].unsubscribed = true
    await addReaders(at('news@acme.example'))
    expect((await getReview()).readers).toEqual([
      { email: 'both@acme.example', firstName: '', lastName: '', unsubscribed: false },
      { email: 'news@acme.example', firstName: '', lastName: '', unsubscribed: true },
    ])
  })

  it('shows everyone on a long list', async () => {
    await addReaders(READERS)
    for (let n = 0; n < 230; n++) resend.state.contacts.push({ id: `n${n}`, email: `p${n}@x.example`, unsubscribed: false, segments: [resend.state.segments[0].id] })
    expect((await getReview()).readers).toHaveLength(232)
  })
})
