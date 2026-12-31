import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, access, sendPaper, sendNotice, writeNews, readWork, readTicker } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  access: vi.fn(),
  sendPaper: vi.fn(),
  sendNotice: vi.fn(),
  writeNews: vi.fn(),
  readWork: vi.fn(),
  readTicker: vi.fn(),
}))

/** The settings table, in memory */
vi.mock('@/lib/db', async () => {
  const { PgDialect } = await vi.importActual<typeof import('drizzle-orm/pg-core')>('drizzle-orm/pg-core')
  /** Follows the condition as written, so a wrong one fails here too */
  const mayChange = (where: SQL, value: string) => {
    const { sql, params: [day, cutOff] } = new PgDialect().sqlToQuery(where)
    if (sql !== '("settings"."value" not like $1 or "settings"."value" < $2)') throw new Error(`Not understood: ${sql}`)
    return !value.startsWith(String(day).slice(0, -1)) || value < String(cutOff)
  }
  const params = (where: SQL) => new PgDialect().sqlToQuery(where).params.map(String)
  return {
    db: {
      select: () => ({ from: () => ({ where: async (where: SQL) => params(where).filter((k) => store.has(k)).map((key) => ({ value: store.get(key) })) }) }),
      insert: () => ({
        values: ({ key, value }: { key: string; value: string }) => ({
          onConflictDoUpdate: ({ setWhere }: { setWhere?: SQL }) => {
            const changed = !store.has(key) || !setWhere || mayChange(setWhere, store.get(key)!)
            if (changed) store.set(key, value)
            return Object.assign(Promise.resolve(), { returning: async () => (changed ? [{ key }] : []) })
          },
        }),
      }),
      delete: () => ({ where: async (where: SQL) => params(where).forEach((k) => store.delete(k)) }),
    },
  }
})
vi.mock('@/lib/secrets', () => ({
  SecretsNotConfiguredError: class extends Error {},
  getSecretSetting: async (key: string) => store.get(key) ?? null,
  setSecretSetting: async (key: string, value: string) => void store.set(key, value),
  deleteSecretSetting: async (key: string) => void store.delete(key),
}))
vi.mock('@/lib/auth', () => ({ getAccess: access }))
vi.mock('@/lib/email', () => ({ sendPaper, sendNotice }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))
vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [] }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '' }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({}) }))
vi.mock('@/lib/paper/news', () => ({ loadNews: async () => [], writeNews }))
vi.mock('@/lib/paper/work', () => ({ readWork }))
vi.mock('@/lib/paper/ticker', async (real) => ({ ...(await real<object>()), readTicker }))

import { NextRequest } from 'next/server'
import { GET } from '@/app/api/cron/paper/route'
import { POST } from '@/app/api/settings/paper/route'
import { makePaper, sendDuePaper } from '@/lib/paper/make'
import { PaperOptionsSchema } from '@/lib/paper/options'
import { getLast, getSource, getTold, saveOptions, saveSource } from '@/lib/paper/store'
import { TickerError } from '@/lib/paper/ticker'

const ORIGIN = 'https://distill.example'
const MORNING = new Date('2026-12-31T05:20:00Z')
const options = PaperOptionsSchema.parse({ on: true, name: 'The Daily', readers: ['ana@acme.example', 'ben@acme.example'], timeZone: 'Europe/London' })
const lead = { headline: 'Rates rose', standfirst: '', paragraphs: ['They did.'], forUs: '', url: 'https://news.example/1', publication: 'News', stream: null, picture: { png: Buffer.from('dots'), alt: 'A', credit: 'B' } }
const news = { lead, second: null, stories: [], also: [] }

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  store.clear()
  await saveOptions(options)
  writeNews.mockResolvedValue(news)
  readWork.mockResolvedValue(null)
  sendPaper.mockImplementation(async (_paper, _name, to: string[]) => ({ sent: true, recipients: to }))
  access.mockResolvedValue({ email: 'ana@acme.example', role: 'accountAdmin' })
})

describe('the daily run', () => {
  it('makes the paper early and has it delivered at the chosen hour, once', async () => {
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ recipients: options.readers })
    const [paper, name, to, when] = sendPaper.mock.calls[0]
    expect([paper.subject, name, to]).toEqual(['The Daily: Rates rose', 'The Daily', options.readers])
    expect(when).toEqual({ at: new Date('2026-12-31T07:00:00Z'), once: '2026-12-31' })
    expect(await getTold()).toEqual(['https://news.example/1'])

    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'already sent' })
    expect(sendPaper).toHaveBeenCalledTimes(1)
  })

  it('does nothing while it is off, without readers, or on a day without a paper', async () => {
    expect(await sendDuePaper(ORIGIN, { now: new Date('2027-01-02T05:20:00Z') })).toMatchObject({ skipped: 'not today' })
    await saveOptions({ ...options, readers: [] })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    await saveOptions({ ...options, on: false })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    store.set('daily_paper', '{"on": true, "readers": ["not an address"]}')
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ skipped: 'off' })
    expect(writeNews).not.toHaveBeenCalled()
  })

  const AGAIN = new Date('2026-12-31T05:50:00Z')

  it('sends the next day too', async () => {
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })).toMatchObject({ sent: true })
  })

  it('puts right in the second run what the first could not, without a word', async () => {
    sendPaper.mockResolvedValueOnce({ sent: false, recipients: [], error: 'Resend is down' })
    expect(await sendDuePaper(ORIGIN, { now: MORNING })).toMatchObject({ sent: false, error: 'Resend is down' })
    expect(await getTold()).toEqual([])
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ sent: true })
    expect(sendNotice).not.toHaveBeenCalled()
  })

  it('says so when the second run fails too, and covers that day in the next paper', async () => {
    await sendDuePaper(ORIGIN, { now: new Date('2026-12-30T05:20:00Z') })
    sendPaper.mockResolvedValue({ sent: false, recipients: [], error: 'Resend is down' })
    await sendDuePaper(ORIGIN, { now: MORNING })
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(sendNotice.mock.calls).toEqual([[options.readers, expect.objectContaining({ subject: 'No paper today' })]])
    sendPaper.mockResolvedValue({ sent: true, recipients: options.readers })
    await sendDuePaper(ORIGIN, { now: new Date('2027-01-01T05:20:00Z') })
    expect(readWork.mock.lastCall![0]).toMatchObject({ from: new Date('2026-12-30T04:00:00Z'), to: new Date('2027-01-01T04:00:00Z'), span: 2 })
  })

  it('tries again for one reader who was refused, and then says who has none', async () => {
    const partly = { sent: true, recipients: ['ana@acme.example'], error: 'ben@acme.example: refused' }
    sendPaper.mockResolvedValue(partly)
    await sendDuePaper(ORIGIN, { now: MORNING })
    expect(sendNotice).not.toHaveBeenCalled()
    await sendDuePaper(ORIGIN, { now: AGAIN, last: true })
    expect(sendPaper.mock.calls.map((c) => c[3].once)).toEqual(['2026-12-31', '2026-12-31'])
    expect(sendNotice).toHaveBeenCalledWith(options.readers, expect.objectContaining({ lines: expect.arrayContaining(['ben@acme.example: refused']) }))
    expect(await sendDuePaper(ORIGIN, { now: AGAIN })).toMatchObject({ skipped: 'already sent' })
  })

  it('gives up in time to say so when the AI never answers', async () => {
    vi.useFakeTimers({ now: MORNING })
    writeNews.mockReturnValue(new Promise(() => {}))
    const run = sendDuePaper(ORIGIN, { now: MORNING, last: true })
    await vi.advanceTimersByTimeAsync(230_000)
    expect(await run).toMatchObject({ sent: false, error: 'Making it took too long.' })
    expect(sendNotice).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('takes over from a run that was cut off, but not from one that is still going', async () => {
    store.set('daily_paper_sent', `2026-12-31 ${MORNING.toISOString()}`)
    expect(await sendDuePaper(ORIGIN, { now: new Date('2026-12-31T05:25:00Z') })).toMatchObject({ skipped: 'already sent' })
    expect(await sendDuePaper(ORIGIN, { now: AGAIN, last: true })).toMatchObject({ sent: true })
  })
})

describe('making a paper', () => {
  const edition = { day: '2026-12-31', from: new Date('2026-12-30T04:00:00Z'), to: new Date('2026-12-31T04:00:00Z'), span: 1 }
  it('goes on without a part that fails, and says so in the paper', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    readTicker.mockRejectedValue(new Error('secret detail'))
    readWork.mockRejectedValue(new Error('Linear answered 500'))
    const { html } = await makePaper(edition)
    expect(html).toContain('Rates rose')
    expect(html).toContain('The figures are missing today')
    expect(html).toContain('The work is missing today')
    expect(html).not.toContain('secret detail')
  })
  it('keeps the last one, with its pictures', async () => {
    await makePaper(edition, MORNING)
    expect(await getLast()).toMatchObject({ day: '2026-12-31', madeAt: MORNING.toISOString(), pictures: [{ id: 'picture-1', png: Buffer.from('dots') }] })
  })
  it('refuses to print an empty one', async () => {
    writeNews.mockResolvedValue({ ...news, lead: null })
    await expect(makePaper(edition)).rejects.toThrow('nothing to print')
  })
})

describe('where the figures come from', () => {
  it('never gives the key for one server to another', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    await saveSource('https://app.example.com/other')
    expect(await getSource()).toEqual({ address: 'https://app.example.com/other', key: 'key' })
    await saveSource('https://evil.example.org/totals')
    expect(await getSource()).toEqual({ address: 'https://evil.example.org/totals', key: null })
  })
  it('forgets both when it is removed', async () => {
    await saveSource('https://app.example.com/totals', 'key')
    await saveSource('')
    expect(await getSource()).toBeNull()
    expect(store.has('api_key_paper_figures')).toBe(false)
  })
})

const post = (body: object) => POST(new NextRequest(`${ORIGIN}/api/settings/paper`, { method: 'POST', body: JSON.stringify(body) }))

describe('the settings address', () => {
  it.each([[null], [{ email: 'x@acme.example', role: 'viewer' }], [{ email: 'x@acme.example', role: 'member' }]])('is for Content Admins', async (who) => {
    access.mockResolvedValue(who)
    for (const body of [{ action: 'make' }, { action: 'save', options }, { action: 'test', to: ['a@acme.example'] }]) expect((await post(body)).status).toBe(403)
  })
  it('lets only an Account Admin change where the figures come from', async () => {
    access.mockResolvedValue({ email: 'c@acme.example', role: 'contentAdmin' })
    expect((await post({ action: 'figures', address: 'https://app.example.com', key: 'k' })).status).toBe(403)
    expect((await post({ action: 'save', options })).status).toBe(200)
  })
  it.each(['http://app.example.com', 'https://localhost/x', 'https://192.168.1.4', 'nonsense'])('refuses %s for the figures', async (address) => {
    expect((await post({ action: 'figures', address })).status).toBe(422)
    expect(readTicker).not.toHaveBeenCalled()
  })
  it('says at once when the figures do not work', async () => {
    readTicker.mockRejectedValue(new TickerError("app.example.com didn't accept the key."))
    const res = await post({ action: 'figures', address: 'https://app.example.com', key: 'wrong' })
    expect([res.status, await res.json()]).toEqual([502, { error: "Saved, but app.example.com didn't accept the key." }])
  })
  it('refuses to turn it on for nobody', async () => {
    expect((await post({ action: 'save', options: { ...options, readers: [] } })).status).toBe(422)
  })
  it('sends a test of the last one only to who was named', async () => {
    expect((await post({ action: 'test', to: ['me@acme.example'] })).status).toBe(409)
    await post({ action: 'make' })
    expect(sendPaper).not.toHaveBeenCalled()
    expect((await post({ action: 'test', to: ['me@acme.example'] })).status).toBe(200)
    expect(sendPaper.mock.calls[0].slice(1)).toEqual(['The Daily', ['me@acme.example']])
  })
})

it('runs only for the scheduler', async () => {
  vi.stubEnv('CRON_SECRET', 'right')
  const get = (key: string) => GET(new NextRequest(`${ORIGIN}/api/cron/paper`, { headers: { authorization: `Bearer ${key}` } }))
  expect((await get('wrong')).status).toBe(401)
  expect(writeNews).not.toHaveBeenCalled()
  await saveOptions({ ...options, on: false })
  expect(await (await get('right')).json()).toMatchObject({ sent: false, skipped: 'off' })
  vi.unstubAllEnvs()
})
