export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { db } from '@/lib/db'
import { syntheses, signals, SIGNAL_STATUSES } from '@/lib/schema'
import { eq, desc, gte, lt, and, or, ilike, getTableColumns } from 'drizzle-orm'
import Link from 'next/link'
import { Can } from '../components/can'
import { SignalCard } from '../components/signal-card'
import { periodLabels, startOfPeriod, endOfPeriod } from '../lib/periods'
import { signalStatusLabel } from '../components/format-utils'
import { SignalTrendSection } from '../components/signal-trend-section'
import { StatusFilterTabs } from '../components/status-filter-tabs'
import { SignalSearch } from '../components/signal-search'
import { SignalSortTabs } from '../components/signal-sort-tabs'
import { parseSignalSort, signalOrderBy, SIGNAL_SORTS, SIGNAL_SORT_LABELS, DEFAULT_SIGNAL_SORT, type SignalSort } from '@/lib/signal-ranking'

const SORT_HINTS: Record<SignalSort, string> = {
  impact: 'Strength blended with the number of accounts and the ARR behind the evidence',
  revenue: 'Total ARR of the accounts behind the evidence',
  accounts: 'Number of distinct accounts behind the evidence',
  strength: 'Number of supporting inputs',
}

export default async function SignalsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; status?: string; q?: string; sort?: string }>
}) {
  const { period, status, q, sort: sortParam } = await searchParams
  const sort = parseSignalSort(sortParam)
  const isFiltered = period && period in periodLabels
  const validStatus = status && (SIGNAL_STATUSES as readonly string[]).includes(status)
    ? (status as (typeof SIGNAL_STATUSES)[number])
    : undefined
  const searchPattern = q ? `%${q}%` : null

  const [latest] = await db
    .select()
    .from(syntheses)
    .orderBy(desc(syntheses.createdAt))
    .limit(1)

  let signalRows: (typeof signals.$inferSelect)[]

  if (isFiltered) {
    const since = startOfPeriod(period)
    const until = endOfPeriod(period)
    const conditions = []
    if (since) conditions.push(gte(syntheses.periodEnd, since))
    if (until) conditions.push(lt(syntheses.periodEnd, until))
    if (validStatus) conditions.push(eq(signals.status, validStatus))
    if (searchPattern) conditions.push(or(ilike(signals.statement, searchPattern), ilike(signals.reasoning, searchPattern))!)

    let query = db
      .select(getTableColumns(signals))
      .from(signals)
      .innerJoin(syntheses, eq(signals.synthesisId, syntheses.id))
      .$dynamic()

    if (conditions.length > 0) {
      query = query.where(and(...conditions))
    }

    signalRows = await query.orderBy(...signalOrderBy(sort))
  } else {
    if (latest) {
      const conditions = [eq(signals.synthesisId, latest.id)]
      if (validStatus) conditions.push(eq(signals.status, validStatus))
      if (searchPattern) conditions.push(or(ilike(signals.statement, searchPattern), ilike(signals.reasoning, searchPattern))!)

      signalRows = await db
        .select()
        .from(signals)
        .where(and(...conditions))
        .orderBy(...signalOrderBy(sort))
    } else {
      signalRows = []
    }
  }

  // How many listed signals trace back to known accounts (summary line)
  const weightedCount = signalRows.filter((s) => s.accountCount > 0).length

  const statusTabs = [
    { label: 'All', value: null as string | null },
    ...SIGNAL_STATUSES.map((s) => ({ label: signalStatusLabel(s), value: s as string | null })),
  ]

  return (
    <div className="space-y-8">
      <div className="animate-fade-up">
        <h1 className="font-display text-lg font-semibold text-ink">
          Internal signals
        </h1>
        <p className="mt-1 text-sm text-muted">
          {signalRows.length === 0
            ? 'No signals yet.'
            : `${signalRows.length} signal${signalRows.length === 1 ? '' : 's'} from your calls and feedback.`}
        </p>
      </div>

      <div className="animate-fade-up" style={{ animationDelay: '80ms' }}>
        <SignalSearch />
      </div>

      {(latest || isFiltered) && (
        <div className="space-y-4">
          <div
            className="animate-fade-up flex items-center gap-3"
            style={{ animationDelay: '100ms' }}
          >
            {isFiltered && (
              <>
                <span className="rounded-full bg-accent-wash px-2.5 py-0.5 text-xs font-medium text-accent">
                  {periodLabels[period]}
                </span>
                <Link
                  href="/dashboard/signals"
                  className="text-xs text-muted transition-colors hover:text-ink"
                >
                  Clear
                </Link>
              </>
            )}
          </div>

          <div
            className="animate-fade-up"
            style={{ animationDelay: '120ms' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <StatusFilterTabs
                tabs={statusTabs}
                activeStatus={validStatus}
                period={isFiltered ? period : undefined}
                sort={sort === DEFAULT_SIGNAL_SORT ? undefined : sort}
              />
              <SignalSortTabs
                sorts={SIGNAL_SORTS.map((value) => ({
                  value,
                  label: SIGNAL_SORT_LABELS[value],
                  title: SORT_HINTS[value],
                }))}
                activeSort={sort}
                defaultSort={DEFAULT_SIGNAL_SORT}
              />
            </div>
            {weightedCount > 0 && (
              <p className="mt-2 text-xs text-muted">
                {weightedCount} of {signalRows.length} signal{signalRows.length === 1 ? '' : 's'} trace back to known
                accounts.{' '}
                <Can role="contentAdmin">
                  <Link href="/dashboard/accounts" className="underline-offset-2 hover:text-ink hover:underline">
                    Manage accounts
                  </Link>
                </Can>
              </p>
            )}
          </div>

          {signalRows.length > 0 ? (
            signalRows.map((signal, i) => (
              <div
                key={signal.id}
                className="animate-fade-up"
                style={{ animationDelay: `${140 + i * 60}ms` }}
              >
                <SignalCard signal={signal} />
              </div>
            ))
          ) : (
            <div
              className="animate-fade-up py-8 text-center"
              style={{ animationDelay: '140ms' }}
            >
              <p className="text-sm italic text-muted">
                {validStatus
                  ? 'No signals with this status.'
                  : isFiltered
                    ? `No signals found for ${periodLabels[period].toLowerCase()}.`
                    : 'No signals detected in this synthesis.'}
              </p>
            </div>
          )}
        </div>
      )}

      {latest && !isFiltered && (
        <Suspense fallback={<div className="h-48 animate-pulse rounded-xl border border-edge bg-panel" />}>
          <SignalTrendSection />
        </Suspense>
      )}

      {!latest && !isFiltered && (
        <div
          className="animate-fade-up py-8 text-center"
          style={{ animationDelay: '80ms' }}
        >
          <div className="mx-auto max-w-md space-y-4">
            <p className="font-display text-lg italic text-ink">
              Welcome to Distill
            </p>
            <p className="text-sm text-dim">
              Add feedback from your team using the{' '}
              <span className="font-medium text-ink">+ Add Feedback</span>{' '}
              button, then run a synthesis to surface the signals that matter.
            </p>
            <ol className="space-y-2 text-left text-sm text-muted">
              <li className="flex gap-2">
                <span className="font-medium text-accent">1.</span>
                Paste customer quotes, support tickets, or team observations
              </li>
              <li className="flex gap-2">
                <span className="font-medium text-accent">2.</span>
                Click <span className="font-medium text-ink">Run Synthesis</span> to
                distill patterns
              </li>
              <li className="flex gap-2">
                <span className="font-medium text-accent">3.</span>
                Review signals ranked by strength and evidence
              </li>
            </ol>
          </div>
        </div>
      )}
    </div>
  )
}
