// ---------------------------------------------------------------------------
// Signal sort orders — mirrors src/lib/signal-ranking.ts in the app so the MCP
// server and the dashboard rank signals the same way.
//
//  impact   (default) strength weighted by the accounts and ARR behind it
//  revenue  total ARR of the accounts behind the evidence
//  accounts number of distinct accounts behind the evidence
//  strength number of supporting inputs
// ---------------------------------------------------------------------------

import { desc, sql, type SQL } from 'drizzle-orm'
import { signals } from './schema.js'

export const SIGNAL_SORTS = ['impact', 'revenue', 'accounts', 'strength'] as const
export type SignalSort = (typeof SIGNAL_SORTS)[number]

const impactScoreExpr: SQL<number> = sql<number>`coalesce(${signals.impactScore}, ${signals.strength})`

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
