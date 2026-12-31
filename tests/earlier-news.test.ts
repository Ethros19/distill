import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'

const { asked, found } = vi.hoisted(() => ({ asked: [] as unknown[], found: { rows: [] as unknown[] } }))
vi.mock('@/lib/db', () => ({
  db: { select: () => ({ from: () => ({ where: (where: unknown) => (asked.push(where), { orderBy: () => ({ limit: async () => found.rows }) }) }) }) },
}))

import { PgDialect } from 'drizzle-orm/pg-core'
import { earlierNews } from '@/lib/earlier-news'

const rhythm = { every: 2, start: '2027-01-04' } as const
const overview = { bottomLine: 'B', items: [], also: [], marketRead: 1 }

beforeEach(() => {
  asked.length = 0
  found.rows = [{ overview }]
})

describe('news from the week without an issue', () => {
  it('comes from the weekly run of the week before', async () => {
    expect(await earlierNews(new Date('2027-01-18T07:00:00Z'), rhythm)).toEqual(overview)
    const { sql, params } = new PgDialect().sqlToQuery(asked[0] as SQL)
    expect(sql).toMatch(/"period_end" >= \$\d[^]*"period_end" < \$\d/)
    expect(params).toEqual(['cron', '2027-01-11T00:00:00.000Z', '2027-01-18T00:00:00.000Z'])
    found.rows = []
    expect(await earlierNews(new Date('2027-01-18T07:00:00Z'), rhythm)).toBeNull()
  })

  it('is not looked for when every week had an issue', async () => {
    expect(await earlierNews(new Date('2027-01-04T07:00:00Z'), rhythm)).toBeNull()
    expect(await earlierNews(new Date('2027-01-18T07:00:00Z'), { every: 1, start: '' })).toBeNull()
    expect(asked).toEqual([])
  })
})
