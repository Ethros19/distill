import { describe, it, expect } from 'vitest'
import { DEFAULT_SIGNAL_SORT, parseSignalSort, signalOrderBy, SIGNAL_SORTS, sortSignals } from '@/lib/signal-ranking'

const rows = [
  { id: 'loud', strength: 8, accountCount: 0, arrTotal: 0, impactScore: 8 },
  { id: 'big-customer', strength: 3, accountCount: 1, arrTotal: 900_000, impactScore: 10.91 },
  { id: 'broad', strength: 4, accountCount: 4, arrTotal: 60_000, impactScore: 15.57 },
  { id: 'legacy', strength: 6, accountCount: 0, arrTotal: 0, impactScore: null },
]

const ids = (list: { id: string }[]) => list.map((r) => r.id)

describe('parseSignalSort', () => {
  it('accepts known sorts and defaults to impact', () => {
    for (const sort of SIGNAL_SORTS) expect(parseSignalSort(sort)).toBe(sort)
    expect(parseSignalSort(undefined)).toBe(DEFAULT_SIGNAL_SORT)
    expect(parseSignalSort('drop table')).toBe('impact')
  })
})

describe('sortSignals', () => {
  it('impact falls back to strength for signals not yet scored', () => {
    expect(ids(sortSignals(rows, 'impact'))).toEqual(['broad', 'big-customer', 'loud', 'legacy'])
  })

  it('revenue ranks by ARR behind the evidence, then accounts, then strength', () => {
    expect(ids(sortSignals(rows, 'revenue'))).toEqual(['big-customer', 'broad', 'loud', 'legacy'])
  })

  it('accounts ranks by distinct accounts', () => {
    expect(ids(sortSignals(rows, 'accounts'))).toEqual(['broad', 'big-customer', 'loud', 'legacy'])
  })

  it('strength keeps the original ranking', () => {
    expect(ids(sortSignals(rows, 'strength'))).toEqual(['loud', 'legacy', 'broad', 'big-customer'])
  })

  it('reduces to strength order when no accounts are set up, and is stable', () => {
    const plain = [
      { id: 'a', strength: 2 },
      { id: 'b', strength: 5 },
      { id: 'c', strength: 2 },
    ]
    for (const sort of SIGNAL_SORTS) expect(ids(sortSignals(plain, sort))).toEqual(['b', 'a', 'c'])
  })

  it('does not mutate its input', () => {
    const copy = [...rows]
    sortSignals(rows, 'revenue')
    expect(rows).toEqual(copy)
  })
})

describe('signalOrderBy', () => {
  it('returns ORDER BY clauses for every sort', () => {
    for (const sort of SIGNAL_SORTS) expect(signalOrderBy(sort).length).toBeGreaterThanOrEqual(2)
  })
})
