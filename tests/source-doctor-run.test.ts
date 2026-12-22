import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Finding } from '@/lib/source-doctor/types'

const saved: string[] = []
vi.mock('@/lib/schema', () => ({ settings: { key: 'k' } }))
vi.mock('drizzle-orm', () => ({ eq: () => ({}) }))
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({ values: (v: { value: string }) => ({ onConflictDoUpdate: async () => { saved.push(v.value) } }) }),
  },
}))

let round = 0
let firstRound: Finding[] = []
let secondRound: Finding[] = []
vi.mock('@/lib/source-doctor/checks', () => ({
  checkPipeline: async () => (round++ === 0 ? firstRound : secondRound),
  checkGranola: async () => [],
  checkEmail: async () => [],
  checkLinear: async () => [],
  checkFeeds: async () => [],
}))

const applyFix = vi.fn(async () => ({ ok: true, message: 'done' }))
vi.mock('@/lib/source-doctor/fixes', () => ({ applyFix: (...a: unknown[]) => applyFix(...(a as [])) }))

const explainError = vi.fn(async () => 'It means X. Do Y.')
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ explainError }) }))

import { runDoctor } from '@/lib/source-doctor/run'

const safe: Finding = {
  id: 'pipeline:unprocessed', sourceType: 'pipeline', sourceName: 'AI structuring', severity: 'warning',
  title: 'stuck', fix: { action: 'retry_unprocessed', label: 'Retry' },
}
const risky: Finding = {
  id: 'feed:1:gone', sourceType: 'feeds', sourceName: 'RSS: a', severity: 'error',
  title: 'gone', fix: { action: 'disable_feed', label: 'Turn off', params: { feedId: '1' } },
}
const unknown: Finding = {
  id: 'feed:2:unknown', sourceType: 'feeds', sourceName: 'RSS: b', severity: 'error',
  title: 'odd', unknownError: 'HTTP 403 from x.test',
}

beforeEach(() => {
  round = 0
  saved.length = 0
  applyFix.mockClear()
  explainError.mockClear()
})

describe('runDoctor', () => {
  it('diagnoses only on a manual run', async () => {
    firstRound = [safe, risky]
    const report = await runDoctor({ trigger: 'manual', autoFix: false })
    expect(applyFix).not.toHaveBeenCalled()
    expect(report.findings.map((f) => f.id)).toEqual([risky.id, safe.id])
    expect(saved).toHaveLength(1)
  })

  it('applies only safe fixes on the daily run and reports what it fixed', async () => {
    firstRound = [safe, risky]
    secondRound = [risky]
    const report = await runDoctor({ trigger: 'cron', autoFix: true })

    expect(applyFix).toHaveBeenCalledTimes(1)
    expect(applyFix).toHaveBeenCalledWith('retry_unprocessed', undefined)
    const fixed = report.findings.find((f) => f.id === safe.id)!
    expect(fixed.severity).toBe('ok')
    expect(fixed.resolved).toEqual({ ok: true, message: 'done', by: 'auto' })
    expect(report.findings.find((f) => f.id === risky.id)!.fix?.action).toBe('disable_feed')
  })

  it('asks the LLM to explain unrecognised errors', async () => {
    firstRound = [unknown]
    const report = await runDoctor({ trigger: 'manual', autoFix: false })
    expect(explainError).toHaveBeenCalledWith(expect.objectContaining({ error: 'HTTP 403 from x.test' }))
    expect(report.findings[0].explanation).toBe('It means X. Do Y.')
  })
})
