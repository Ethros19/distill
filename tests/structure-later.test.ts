import { describe, it, expect, vi, beforeEach } from 'vitest'

const { after, structureInput, provider, saved } = vi.hoisted(() => ({
  after: vi.fn(), structureInput: vi.fn(), provider: vi.fn(), saved: [] as Record<string, unknown>[],
}))
vi.mock('next/server', () => ({ after }))
vi.mock('drizzle-orm', () => ({ eq: () => ({}) }))
vi.mock('@/lib/schema', () => ({ inputs: {} }))
vi.mock('@/lib/structurer', () => ({ structureInput }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: provider }))
vi.mock('@/lib/db', () => ({
  db: { update: () => ({ set: (v: Record<string, unknown>) => ({ where: async () => { saved.push(v) } }) }) },
}))

import { structureLater } from '@/lib/structure-later'

const item = (id: string, keepStream = false) => ({ id, content: id, source: 'linear', contributor: 'c', keepStream })
const runAfter = () => (after.mock.calls[0][0] as () => Promise<void>)()

beforeEach(() => {
  vi.clearAllMocks()
  saved.length = 0
  provider.mockResolvedValue({})
  structureInput.mockResolvedValue({ summary: 's', stream: 'product' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('structureLater', () => {
  it('hands the work to after() and waits for all of it', async () => {
    structureLater(Array.from({ length: 10 }, (_, i) => item(String(i))))
    expect(structureInput).not.toHaveBeenCalled()
    await runAfter()
    expect(saved).toHaveLength(10)
    expect(saved[0]).toMatchObject({ status: 'processed', stream: 'product' })
  })

  it('never runs more than four model calls at once', async () => {
    let running = 0
    let peak = 0
    structureInput.mockImplementation(async () => {
      peak = Math.max(peak, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      return { summary: 's' }
    })
    structureLater(Array.from({ length: 12 }, (_, i) => item(String(i))))
    await runAfter()
    expect(peak).toBe(4)
  })

  it('carries on past a failure and keeps a stream set at intake', async () => {
    structureInput.mockRejectedValueOnce(new Error('overloaded'))
    structureLater([item('a'), item('b', true)])
    await runAfter()
    expect(saved).toHaveLength(1)
    expect(saved[0]).not.toHaveProperty('stream')
  })

  it('does nothing without items, and survives having no AI provider', async () => {
    structureLater([])
    expect(after).not.toHaveBeenCalled()
    provider.mockRejectedValue(new Error('no key'))
    structureLater([item('a')])
    await expect(runAfter()).resolves.toBeUndefined()
    expect(saved).toHaveLength(0)
  })
})
