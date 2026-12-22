import { describe, it, expect, vi, beforeEach } from 'vitest'

const ID = '11111111-1111-4111-8111-111111111111'
const feed = {
  id: ID,
  name: 'Acme',
  url: 'https://x.test/feed',
  lastPolledAt: new Date(Date.now() - 100 * 86_400_000),
  createdAt: new Date(0),
}
let rows: unknown[] = [feed]

vi.mock('@/lib/db', () => ({
  db: {
    query: { feedSources: { findFirst: async () => rows[0] } },
  },
}))
const pollAndRecord = vi.fn()
const removeFeed = vi.fn()
vi.mock('@/lib/feed-poller', () => ({
  pollAndRecord: (...a: unknown[]) => pollAndRecord(...a),
  removeFeed: (...a: unknown[]) => removeFeed(...a),
}))
vi.mock('@/lib/structurer', () => ({ structureInput: vi.fn() }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: vi.fn() }))

import { applyFix } from '@/lib/source-doctor/fixes'
import { SAFE_FIXES } from '@/lib/source-doctor/types'

beforeEach(() => {
  rows = [feed]
  pollAndRecord.mockReset()
  removeFeed.mockReset()
})

describe('removing feeds', () => {
  it('removes the feed and says how many items were kept', async () => {
    removeFeed.mockResolvedValue(17)
    const result = await applyFix('remove_feed', { feedId: ID })
    expect(removeFeed).toHaveBeenCalledWith(ID)
    expect(result).toEqual({ ok: true, message: 'Removed. Its 17 past items were kept.' })
  })

  it('refuses an invalid id or a feed that is already gone', async () => {
    await expect(applyFix('remove_feed', { feedId: 'nope' })).rejects.toThrow()
    rows = []
    await expect(applyFix('remove_feed', { feedId: ID })).rejects.toThrow()
    expect(removeFeed).not.toHaveBeenCalled()
  })

  it('is never applied automatically', () => {
    expect([...SAFE_FIXES]).not.toContain('remove_feed')
    expect([...SAFE_FIXES]).not.toContain('disable_feed')
  })

  it('explains a failed retry and offers what to do next', async () => {
    pollAndRecord.mockResolvedValue({ ok: false, error: 'Status code 403' })
    const result = await applyFix('repoll_feed', { feedId: ID })
    expect(result.message).toContain('refusing')
    expect(result.message).not.toMatch(/403|status code/i)
    expect(result.next?.map((f) => f.action)).toEqual(['disable_feed', 'remove_feed'])
  })
})
