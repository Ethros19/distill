import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks: a db stub whose selects resolve to rows keyed by table name, and that
// records every inArray list and every update
// ---------------------------------------------------------------------------

const { tableResults, updates, inArrayLists } = vi.hoisted(() => ({
  tableResults: new Map<string, unknown[]>(),
  updates: [] as { set: Record<string, unknown>; where: unknown }[],
  inArrayLists: [] as unknown[][],
}))

function tableName(table: unknown): string {
  const sym = Object.getOwnPropertySymbols(table as object).find((s) => s.description === 'drizzle:Name')
  return sym ? String((table as Record<symbol, unknown>)[sym]) : 'unknown'
}

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>()
  return {
    ...actual,
    inArray: (column: unknown, list: unknown[]) => {
      inArrayLists.push(list)
      return actual.inArray(column as never, list as never)
    },
  }
})

vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      let name = 'unknown'
      const chain: Record<string, unknown> = {
        from: (table: unknown) => {
          name = tableName(table)
          return chain
        },
        where: () => chain,
        innerJoin: () => chain,
        orderBy: () => chain,
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(tableResults.get(name) ?? []).then(resolve, reject),
      }
      return chain
    },
    update: () => ({
      set: (set: Record<string, unknown>) => ({
        where: async (where: unknown) => {
          updates.push({ set, where })
        },
      }),
    }),
  },
}))

import { refreshSignalImpact, relinkInputsToAccounts } from '@/lib/account-impact'

const ACME = { id: 'acct-acme', name: 'Acme', domains: ['acme.com'], arr: 500_000, tier: null }
const IN_1 = '11111111-1111-4111-8111-111111111111'
const IN_2 = '22222222-2222-4222-8222-222222222222'

beforeEach(() => {
  tableResults.clear()
  updates.length = 0
  inArrayLists.length = 0
  tableResults.set('accounts', [ACME])
})

describe('relinkInputsToAccounts', () => {
  it('links customer feedback by domain or name but never links RSS feed items', async () => {
    tableResults.set('inputs', [
      { id: 'email', source: 'email', contributor: 'pat@acme.com', accountId: null, accountMatchedBy: null },
      { id: 'feed', source: 'rss', contributor: 'Acme', accountId: null, accountMatchedBy: null },
      // A feed item linked before this rule existed is unlinked again
      { id: 'old-feed', source: 'rss', contributor: 'Acme', accountId: ACME.id, accountMatchedBy: 'name' },
    ])

    const changed = await relinkInputsToAccounts()

    expect(changed).toBe(2)
    const linked = updates.find((u) => u.set.accountId === ACME.id)
    const unlinked = updates.find((u) => u.set.accountId === null)
    expect(linked?.set).toEqual({ accountId: ACME.id, accountMatchedBy: 'domain' })
    expect(unlinked?.set).toEqual({ accountId: null, accountMatchedBy: null })
    expect(inArrayLists).toContainEqual(['email'])
    expect(inArrayLists).toContainEqual(['old-feed'])
  })
})

describe('refreshSignalImpact', () => {
  it('ignores malformed evidence ids instead of failing every signal', async () => {
    tableResults.set('signals', [
      { id: 'sig-1', evidence: [IN_1, 'id1', 'not-a-uuid'], strength: 3, accountCount: 0, arrTotal: 0, impactScore: null },
      { id: 'sig-2', evidence: [IN_2], strength: 2, accountCount: 0, arrTotal: 0, impactScore: null },
    ])
    tableResults.set('inputs', [
      { id: IN_1, accountId: ACME.id },
      { id: IN_2, accountId: null },
    ])

    const updated = await refreshSignalImpact()

    // Only real UUIDs reach the uuid query
    expect(inArrayLists).toEqual([[IN_1, IN_2]])
    expect(updated).toBe(2)
    const sig1 = updates.find((u) => u.set.accountCount === 1)
    expect(sig1?.set).toMatchObject({ accountCount: 1, arrTotal: 500_000 })
  })
})
