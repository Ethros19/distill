import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store } = vi.hoisted(() => ({ store: new Map<string, string>() }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [...store].map(([key, value]) => ({ key, value })) }) }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))

import type { Article } from '@/lib/article-store'
import { likelyNumber, numbersOf, saveNumber } from '@/lib/issue-numbers'
import type { Listed } from '@/lib/resend'

const sent = (id: string, day: string, patch: object = {}) => ({ id, name: `Newsletter: ${id}`, status: 'sent', segment_id: 'list', scheduled_at: null, sent_at: `2027-01-${day} 14:00:00.000000+00`, ...patch }) as Listed
const article = (broadcastId: string, patch: object = {}) => ({ id: `of-${broadcastId}`, broadcastId, ...patch }) as Article
const numbers = (broadcasts: Listed[], articles: Article[] = [], kept = {}) => Object.fromEntries(numbersOf(broadcasts, articles, kept))

beforeEach(() => store.clear())

describe("the newsletter's issue numbers", () => {
  it('count what went out in order, also from before there were numbers', () => {
    expect(numbers([sent('c', '19'), sent('b', '12', { name: 'Renamed by hand' }), sent('a', '05')], [article('b')])).toEqual({ a: 1, b: 2, c: 3 })
  })

  it("use none up for drafts, tests and the company's other emails to the same readers", () => {
    expect(numbers([sent('draft', '01', { status: 'draft', sent_at: null }), sent('test', '02', { name: 'TEST BROADCAST' }), sent('called-off', '03', { status: 'canceled' }), sent('a', '05')])).toEqual({ a: 1 })
  })

  it('stay as printed, and go on from there when an earlier one was deleted in Resend', () => {
    expect(numbers([sent('c', '19'), sent('b', '12')], [], { a: 1, b: 2 })).toEqual({ b: 2, c: 3 })
    expect(numbers([sent('b', '12')], [article('a', { sentAt: '2027-01-05T14:00:00Z' }), article('never-sent')])).toEqual({ a: 1, b: 2 })
  })

  it('are taken by one that is scheduled or on its way', () => {
    expect(numbers([sent('now', '01', { status: 'queued', sent_at: null }), sent('later', '01', { status: 'scheduled', sent_at: null, scheduled_at: '2027-01-26T14:00:00Z' }), sent('a', '05')])).toEqual({ a: 1, later: 2, now: 3 })
  })

  it('are kept with the draft they are printed in, for its preview', async () => {
    expect(await likelyNumber()).toBe(1)
    await saveNumber('a', 1)
    await saveNumber('b', 2)
    expect([await likelyNumber('a'), await likelyNumber('b'), await likelyNumber()]).toEqual([1, 2, 3])
  })
})
