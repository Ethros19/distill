export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { db } from '@/lib/db'
import { syntheses, signals, SIGNAL_STATUSES } from '@/lib/schema'
import { eq, desc, gte, and, or, ilike, inArray, getTableColumns } from 'drizzle-orm'
import Link from 'next/link'
import { Can } from '../components/can'
import { CARD_GRID } from '../components/card-grid'
import { SignalCard } from '../components/signal-card'
import { periodLabels, startOfPeriod } from '../lib/periods'
import { signalStatusLabel } from '../components/format-utils'
import { SignalTrendSection } from '../components/signal-trend-section'
import { StatusFilterTabs } from '../components/status-filter-tabs'
import { SignalSearch } from '../components/signal-search'
import { SignalSortTabs } from '../components/signal-sort-tabs'
import { contains } from '@/lib/like'
import { parseSignalSort, signalOrderBy, SIGNAL_SORTS, SIGNAL_SORT_LABELS, DEFAULT_SIGNAL_SORT, type SignalSort } from '@/lib/signal-ranking'

const PAGE_SIZE = 20
const PAGE_LINK =
  'rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink'

const SORT_HINTS: Record<SignalSort, string> = {
  impact: 'Strength blended with the number of accounts and the ARR behind the evidence',
  revenue: 'Total ARR of the accounts behind the evidence',
  accounts: 'Number of distinct accounts behind the evidence',
  strength: 'Number of supporting inputs',
}

export default async function SignalsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; status?: string; q?: string; sort?: string; page?: string }>
}) {
  const { period, status, q, sort: sortParam, page } = await searchParams
  const sort = parseSignalSort(sortParam)
  const isFiltered = period && period in periodLabels
  const validStatus = status && (SIGNAL_STATUSES as readonly string[]).includes(status)
    ? (status as (typeof SIGNAL_STATUSES)[number])
    : undefined
  const matches = [
    validStatus && eq(signals.status, validStatus),
    q && or(ilike(signals.statement, contains(q)), ilike(signals.reasoning, contains(q))),
  ].filter((c) => !!c)

  const latestRun = db.select({ id: syntheses.id }).from(syntheses).orderBy(desc(syntheses.createdAt)).limit(1)
  const since = isFiltered ? startOfPeriod(period) : null
  const [[latest], signalRows] = await Promise.all([
    latestRun,
    isFiltered
      ? db
          .select(getTableColumns(signals))
          .from(signals)
          .innerJoin(syntheses, eq(signals.synthesisId, syntheses.id))
          .where(and(since ? gte(syntheses.periodEnd, since) : undefined, ...matches))
          .orderBy(...signalOrderBy(sort), signals.id)
      : db
          .select()
          .from(signals)
          .where(and(inArray(signals.synthesisId, latestRun), ...matches))
          .orderBy(...signalOrderBy(sort), signals.id),
  ])

  // ponytail: reads every match and shows one page of them. Fine for thousands; use limit/offset past that.
  const pageCount = Math.max(1, Math.ceil(signalRows.length / PAGE_SIZE))
  const pageNum = Math.min(pageCount, Math.max(1, parseInt(page || '1', 10) || 1))
  const shown = signalRows.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE)
  const pageHref = (n: number) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ period, status, q, sort: sortParam })) if (value) params.set(key, value)
    if (n > 1) params.set('page', String(n))
    const qs = params.toString()
    return `/dashboard/signals${qs ? `?${qs}` : ''}`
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
            <div className={CARD_GRID}>
              {shown.map((signal) => <SignalCard key={signal.id} signal={signal} />)}
            </div>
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

          {pageCount > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-between">
              {pageNum > 1 ? (
                <Link href={pageHref(pageNum - 1)} className={PAGE_LINK}>&larr; Previous</Link>
              ) : (
                <span className={`${PAGE_LINK} pointer-events-none opacity-40`}>&larr; Previous</span>
              )}
              <span className="text-xs text-muted">Page {pageNum} of {pageCount}</span>
              {pageNum < pageCount ? (
                <Link href={pageHref(pageNum + 1)} className={PAGE_LINK}>Next &rarr;</Link>
              ) : (
                <span className={`${PAGE_LINK} pointer-events-none opacity-40`}>Next &rarr;</span>
              )}
            </nav>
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
              button. The signals that matter show here after{' '}
              <Can role="contentAdmin" fallback="the next weekly synthesis.">the next weekly synthesis, or sooner if you run one.</Can>
            </p>
            <ol className="space-y-2 text-left text-sm text-muted">
              <li className="flex gap-2">
                <span className="font-medium text-accent">1.</span>
                Paste customer quotes, support tickets, or team observations
              </li>
              <li className="flex gap-2">
                <span className="font-medium text-accent">2.</span>
                <span>
                  Distill finds the patterns each week
                  <Can role="contentAdmin">
                    , or click <span className="font-medium text-ink">Run Synthesis</span> to do it now
                  </Can>
                </span>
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
