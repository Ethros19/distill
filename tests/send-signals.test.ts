import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ sentFor: null as string | null, send: vi.fn() }))

vi.mock('@/lib/db', () => ({
  db: {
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
vi.mock('@/lib/email', () => ({ sendDigestEmail: state.send }))

import { sendWeeklySignals } from '@/lib/send-signals'

const letter = { subject: 'S', html: '' }
const send = (day = '2027-01-04') => sendWeeklySignals(letter, 'http://localhost', new Date(`${day}T07:03:00Z`))

describe('sendWeeklySignals', () => {
  beforeEach(() => {
    state.sentFor = null
    state.send.mockReset().mockResolvedValue({ sent: true, recipients: ['a@acme.example'] })
  })

  it('sends once a week, even when the job is called twice', async () => {
    expect(await send()).toMatchObject({ sent: true, recipients: ['a@acme.example'] })
    expect(await send()).toEqual({ sent: false, recipients: [] })
    expect(state.send).toHaveBeenCalledExactlyOnceWith({ signals: letter, origin: 'http://localhost' })
    expect(await send('2027-01-11')).toMatchObject({ sent: true })
  })

  it('can be tried again only when nobody got it', async () => {
    state.send.mockResolvedValueOnce({ sent: false, recipients: [], error: 'network down' })
    expect(await send()).toMatchObject({ error: 'network down' })
    state.send.mockResolvedValueOnce({ sent: true, recipients: ['a@acme.example'], error: 'b: bad address' })
    expect(await send()).toMatchObject({ sent: true, error: 'b: bad address' })
    expect(await send()).toEqual({ sent: false, recipients: [] })
  })
})
