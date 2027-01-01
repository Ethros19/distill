import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import schedule from '../vercel.json'

const { fillChoices } = vi.hoisted(() => ({ fillChoices: vi.fn() }))
vi.mock('@/lib/article-rounds', () => ({ fillChoices }))

import { GET } from '@/app/api/cron/issues/route'

const times = schedule.crons.filter(({ path }) => path === '/api/cron/issues').map(({ schedule }) => schedule)
const run = (at: string, secret = 'cron-secret') => GET(new NextRequest('https://d.example/api/cron/issues', { headers: { authorization: `Bearer ${secret}`, 'x-vercel-cron-schedule': at } }))

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'cron-secret')
  fillChoices.mockReset().mockResolvedValue({ status: 'wrote', ready: 1 })
})
afterEach(() => vi.unstubAllEnvs())

describe('writing the articles to choose from', () => {
  it('refuses anyone without the secret', async () => {
    expect((await run(times[0], 'wrong')).status).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await run(times[0], '')).status).toBe(401)
    expect(fillChoices).not.toHaveBeenCalled()
  })

  it('has a run for each of the three, one to spare, and a last one that only reports', async () => {
    for (const at of times) expect((await run(at)).status).toBe(200)
    expect(fillChoices.mock.calls.map(([, , last]) => last)).toEqual([false, false, false, false, true])
  })

  it('shows a failure in Vercel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fillChoices.mockResolvedValueOnce({ status: 'failed', ready: 1, error: 'No' })
    expect((await run(times[0])).status).toBe(500)
    fillChoices.mockRejectedValueOnce(new Error('down'))
    expect((await run(times[0])).status).toBe(500)
  })
})
