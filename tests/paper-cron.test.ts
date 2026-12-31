import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { crons } from '../vercel.json'

const { sendDuePaper } = vi.hoisted(() => ({ sendDuePaper: vi.fn() }))
vi.mock('@/lib/paper/make', () => ({ sendDuePaper }))

import { GET } from '@/app/api/cron/paper/route'

const run = (headers: Record<string, string>) => GET(new NextRequest('https://distill.example.com/api/cron/paper', { headers }))
const key = { authorization: 'Bearer secret' }

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'secret')
  sendDuePaper.mockReset().mockResolvedValue({ sent: true, recipients: ['ana@acme.example'] })
})

describe('the daily run', () => {
  it('is only for the scheduler', async () => {
    expect((await run({})).status).toBe(401)
    expect((await run({ authorization: 'Bearer wrong' })).status).toBe(401)
    expect(sendDuePaper).not.toHaveBeenCalled()
  })

  it('runs twice, and only the second is the last', async () => {
    const schedules = crons.filter((c) => c.path === '/api/cron/paper').map((c) => c.schedule)
    for (const schedule of schedules) await run({ ...key, 'x-vercel-cron-schedule': schedule })
    expect(sendDuePaper.mock.calls.map((c) => c[1].last)).toEqual([false, true])
  })

  it('counts as the last when something else than Vercel starts it', async () => {
    await run(key)
    expect(sendDuePaper.mock.lastCall![1]).toEqual({ last: true })
  })

  it('never answers with an address, and fails loudly when nothing went out', async () => {
    expect(await (await run(key)).json()).toEqual({ sent: true, recipients: 1 })
    sendDuePaper.mockResolvedValue({ sent: false, recipients: [], error: 'down' })
    expect((await run(key)).status).toBe(500)
  })
})
