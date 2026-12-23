import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ runs: [] as { id: string }[], sentFor: null as string | null, send: vi.fn() }))

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => state.runs }) }) }) }),
    insert: () => ({
      values: ({ value }: { value: string }) => ({
        onConflictDoUpdate: () => ({
          returning: async () => {
            if (state.sentFor === value) return []
            state.sentFor = value
            return [{ key: 'signals_sent' }]
          },
        }),
      }),
    }),
    delete: () => ({ where: async () => { state.sentFor = null } }),
  },
}))
vi.mock('@/lib/weekly-email', () => ({ buildLetters: async (run: { id: string }) => ({ signals: { subject: run.id, html: '' }, newsletter: { subject: 'N', html: '' } }) }))
vi.mock('@/lib/email', () => ({ sendDigestEmail: state.send }))

import { GET } from '@/app/api/cron/signals/route'

const call = (secret = 'test-secret') => GET(new NextRequest('http://localhost/api/cron/signals', { headers: { authorization: `Bearer ${secret}` } }))

describe('GET /api/cron/signals', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-29T14:00:20Z'), toFake: ['Date'] })
    process.env.CRON_SECRET = 'test-secret'
    Object.assign(state, { runs: [{ id: 'this-week' }], sentFor: null })
    state.send.mockReset().mockResolvedValue({ sent: true, recipients: ['a@acme.example'] })
  })
  afterEach(() => vi.useRealTimers())

  it('needs the cron secret', async () => {
    expect((await call('wrong')).status).toBe(401)
    expect(state.send).not.toHaveBeenCalled()
  })

  it('sends only Signals, once, even when it is called twice', async () => {
    expect(await (await call()).json()).toMatchObject({ status: 'completed', sent: true, recipients: ['a@acme.example'] })
    expect(await (await call()).json()).toMatchObject({ status: 'skipped', reason: 'already sent' })
    expect(state.send).toHaveBeenCalledExactlyOnceWith({ signals: { subject: 'this-week', html: '' }, origin: 'http://localhost' })
  })

  it('does nothing at the other hour, or without a synthesis this week', async () => {
    vi.setSystemTime(new Date('2026-12-29T13:00:20Z'))
    expect(await (await call()).json()).toMatchObject({ status: 'skipped' })
    vi.setSystemTime(new Date('2026-12-29T14:00:20Z'))
    state.runs = []
    expect(await (await call()).json()).toMatchObject({ status: 'skipped' })
    expect(state.send).not.toHaveBeenCalled()
  })

  it('reports a failure, and tries again only when nobody got it', async () => {
    state.send.mockResolvedValueOnce({ sent: false, recipients: [], error: 'network down' })
    expect((await call()).status).toBe(500)
    state.send.mockResolvedValueOnce({ sent: true, recipients: ['a@acme.example'], error: 'b: bad address' })
    expect((await call()).status).toBe(500)
    expect(await (await call()).json()).toMatchObject({ reason: 'already sent' })
  })
})
