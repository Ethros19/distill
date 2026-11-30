// ---------------------------------------------------------------------------
// Signal ranking — the sort orders signals can be listed in.
//
//  impact   (default) strength blended with accounts and ARR, see
//           computeImpactScore in lib/accounts.ts
//  revenue  total ARR of the accounts behind the evidence
//  accounts number of distinct accounts behind the evidence
//  strength number of supporting inputs (the original ranking)
//
// Every order breaks ties by strength, so with no account data set up all
// four orders reduce to today's strength ranking.
// ---------------------------------------------------------------------------

import { desc, sql, type SQL } from 'drizzle-orm'
import { signals } from './schema'

export const SIGNAL_SORTS = ['impact', 'revenue', 'accounts', 'strength'] as const
export type SignalSort = (typeof SIGNAL_SORTS)[number]
export const DEFAULT_SIGNAL_SORT: SignalSort = 'impact'

export const SIGNAL_SORT_LABELS: Record<SignalSort, string> = {
  impact: 'Impact',
  revenue: 'Revenue',
  accounts: 'Accounts',
  strength: 'Strength',
}

export function parseSignalSort(value: string | null | undefined): SignalSort {
  return value && (SIGNAL_SORTS as readonly string[]).includes(value)
    ? (value as SignalSort)
    : DEFAULT_SIGNAL_SORT
}

/** Impact score, falling back to strength for signals not yet scored. */
export const impactScoreExpr: SQL<number> = sql<number>`coalesce(${signals.impactScore}, ${signals.strength})`

/** Drizzle ORDER BY clauses for a sort, for use with `.orderBy(...signalOrderBy(sort))`. */
export function signalOrderBy(sort: SignalSort): SQL[] {
  switch (sort) {
    case 'revenue':
      return [desc(signals.arrTotal), desc(signals.accountCount), desc(signals.strength)]
    case 'accounts':
      return [desc(signals.accountCount), desc(signals.arrTotal), desc(signals.strength)]
    case 'strength':
      return [desc(signals.strength), desc(impactScoreExpr)]
    case 'impact':
    default:
      return [desc(impactScoreExpr), desc(signals.strength)]
  }
}

export interface RankableSignal {
  strength: number
  accountCount?: number | null
  arrTotal?: number | null
  impactScore?: number | null
}

function keyFor(signal: RankableSignal, sort: SignalSort): number[] {
  const strength = signal.strength ?? 0
  const accounts = signal.accountCount ?? 0
  const arr = Number(signal.arrTotal ?? 0)
  const impact = signal.impactScore ?? strength
  switch (sort) {
    case 'revenue':
      return [arr, accounts, strength]
    case 'accounts':
      return [accounts, arr, strength]
    case 'strength':
      return [strength, impact]
    case 'impact':
    default:
      return [impact, strength]
  }
}

/** In-memory equivalent of signalOrderBy, for lists already loaded. Stable. */
export function sortSignals<T extends RankableSignal>(rows: T[], sort: SignalSort): T[] {
  return rows
    .map((row, index) => ({ row, index, key: keyFor(row, sort) }))
    .sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        if (b.key[i] !== a.key[i]) return b.key[i] - a.key[i]
      }
      return a.index - b.index
    })
    .map((entry) => entry.row)
}
