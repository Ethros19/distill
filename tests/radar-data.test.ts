import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  saved: undefined as string | undefined,
  writes: [] as Record<string, { synopsis: string; basis: string; at: number }>[],
  articles: ['a1'],
  tasks: [] as (() => Promise<void>)[],
  generateText: vi.fn(),
  executes: 0,
  wording: '',
}))
vi.mock('next/server', () => ({ after: (fn: () => Promise<void>) => h.tasks.push(fn) }))
vi.mock('@/lib/stream-config', () => ({
  getStreams: async () => [{ id: 'product', label: 'Product' }],
  deriveStreamMaps: () => ({ labels: { product: 'Product' } }),
}))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme' }) }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => h.wording }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText: h.generateText }) }))
vi.mock('@/lib/db', () => ({
  db: {
    // Volume, themes, then articles
    execute: async () => ({
      rows: h.executes++ % 3 === 2 ? h.articles.map((id) => ({ id, stream: 'product', summary: `about ${id}`, created_at: '2026-01-01' })) : [],
    }),
    select: () => ({ from: () => ({ where: async () => (h.saved ? [{ value: h.saved }] : []) }) }),
    insert: () => ({
      values: ({ value }: { value: string }) => ({
        onConflictDoUpdate: async () => {
          h.saved = value
          h.writes.push(JSON.parse(value))
        },
      }),
    }),
  },
}))

import { getRadarData } from '@/app/dashboard/radar/lib/radar-data'

const reply = (synopsis: string) => JSON.stringify({ synopsis, company_implication: 'x' })
const runAfter = async () => { for (const task of h.tasks.splice(0)) await task() }

beforeEach(() => {
  h.saved = undefined
  h.writes.length = 0
  h.tasks.length = 0
  h.articles = ['a1']
  h.wording = ''
  h.generateText.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('radar briefs', () => {
  it('are written once and then read back', async () => {
    h.generateText.mockResolvedValue(reply('first'))
    expect((await getRadarData())[0].synopsis).toBe('first')
    await runAfter()
    expect((await getRadarData())[0].synopsis).toBe('first')
    expect(h.tasks).toHaveLength(0)
    expect(h.generateText).toHaveBeenCalledTimes(1)
  })

  it('are written again when the preferred words change', async () => {
    h.generateText.mockResolvedValue(reply('x'))
    await getRadarData()
    await runAfter()
    h.wording = 'British spelling'
    await getRadarData()
    await runAfter()
    expect(h.generateText.mock.calls.map(([c]) => c.system.includes('British spelling'))).toEqual([false, true])
  })

  it('show the last one while new articles are written up', async () => {
    h.generateText.mockResolvedValueOnce(reply('first')).mockResolvedValueOnce(reply('second'))
    await getRadarData()
    await runAfter()
    h.articles = ['a1', 'a2']
    expect((await getRadarData())[0].synopsis).toBe('first')
    expect(h.generateText).toHaveBeenCalledTimes(1)
    await runAfter()
    expect((await getRadarData())[0].synopsis).toBe('second')
  })

  it('keep the last one when the AI fails, and never save a failure', async () => {
    h.generateText.mockRejectedValueOnce(new Error('overloaded'))
    expect((await getRadarData())[0].synopsis).toContain('1 articles available')
    await runAfter()
    expect(h.writes).toHaveLength(0)

    h.generateText.mockResolvedValueOnce(reply('good')).mockRejectedValueOnce(new Error('overloaded'))
    await getRadarData()
    await runAfter()
    h.articles = ['a2']
    await getRadarData()
    await runAfter()
    expect(h.writes.at(-1)?.product.synopsis).toBe('good')
  })
})
