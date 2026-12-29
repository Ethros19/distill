export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { inArray } from 'drizzle-orm'
import type { Metadata } from 'next'
import { db } from '@/lib/db'
import { finishedWeeks, isQuarter, quarterLabel, quarterOf, weeksOf } from '@/lib/quarter'
import { inputs, signals } from '@/lib/schema'
import { getReport, isComplete, listReports, type Trend, type TrendReport } from '@/lib/trends'
import { Can } from '../components/can'
import { CARD_GRID } from '../components/card-grid'
import { MarketSources, type Source } from '../components/overview-brief'
import { WriteButton } from './write-button'

export const metadata: Metadata = { title: 'Macro Trend Report | Distill' }

const DIRECTION: Record<Trend['direction'], string> = {
  growing: 'Growing',
  fading: 'Fading',
  new: 'New this quarter',
  turning: 'Changing course',
}

const day = (week: string) => new Date(week).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Which weeks of the quarter a trend was seen in */
function WeekStrip({ weeks, seen }: { weeks: string[]; seen: Set<string> }) {
  const label = `Seen in ${seen.size} of ${weeks.length} weeks`
  return (
    <div className="mt-4 flex items-center gap-3">
      <div className="flex flex-1 gap-1" aria-hidden="true">
        {weeks.map((week) => (
          <span key={week} title={`Week of ${day(week)}`} className={`h-2 flex-1 rounded-sm ${seen.has(week) ? 'bg-accent' : 'bg-edge'}`} />
        ))}
      </div>
      <span className="shrink-0 text-xs text-dim">{label}</span>
    </div>
  )
}

function EvidenceList({ evidence, rows }: { evidence: Trend['evidence']; rows: Map<string, Source> }) {
  return (
    <details className="group text-sm text-dim">
      <summary className="cursor-pointer text-accent underline-offset-2 hover:underline">What this is based on</summary>
      <ol className="mt-3 space-y-3">
        {evidence.map((e, i) => (
          <li key={i} className="leading-relaxed">
            <span className="font-medium text-ink">Week of {day(e.week)}: </span>
            {e.text}
            <ul className="mt-1 space-y-0.5 text-xs">
              <MarketSources ids={e.inputs.slice(0, 3)} rows={rows} />
            </ul>
          </li>
        ))}
      </ol>
    </details>
  )
}

async function Report({ report }: { report: TrendReport }) {
  const evidence = [...report.trends, ...report.watch].flatMap((t) => t.evidence)
  const inputIds = [...new Set(evidence.flatMap((e) => e.inputs.slice(0, 3)))]
  const signalIds = [...new Set(report.trends.flatMap((t) => t.signals))]
  const [sourceRows, signalRows] = await Promise.all([
    inputIds.length > 0
      ? db
          .select({ id: inputs.id, source: inputs.source, contributor: inputs.contributor, feedUrl: inputs.feedUrl, rawContent: inputs.rawContent, createdAt: inputs.createdAt })
          .from(inputs)
          .where(inArray(inputs.id, inputIds))
      : [],
    signalIds.length > 0 ? db.select({ id: signals.id, statement: signals.statement }).from(signals).where(inArray(signals.id, signalIds)) : [],
  ])
  const rows = new Map(sourceRows.map((row) => [row.id, row]))

  return (
    <div className="space-y-6">
      <div className="max-w-3xl space-y-3 text-lg leading-relaxed text-ink">
        <p>{report.bottomLine}</p>
        {report.sinceLast && <p className="text-base text-dim">{report.sinceLast}</p>}
      </div>
      <ol className={CARD_GRID}>
        {report.trends.map((trend, i) => (
          <li key={i} className="rounded-xl border border-edge bg-panel p-5 sm:p-6">
            <p className="text-xs font-medium text-accent">{DIRECTION[trend.direction]}</p>
            <h3 className="mt-1 text-pretty font-semibold leading-snug text-ink">{trend.title}</h3>
            <WeekStrip weeks={report.weeks} seen={new Set(trend.evidence.map((e) => e.week))} />
            <p className="mt-4 text-[15px] leading-relaxed text-dim">{trend.what}</p>
            <div className="mb-4 mt-4 space-y-3 rounded-lg bg-panel-alt px-4 py-3 text-[15px] leading-relaxed text-ink">
              <p>
                <span className="font-semibold">Why it matters: </span>
                {trend.why}
              </p>
              {trend.action && (
                <p>
                  <span className="font-semibold text-accent">What it calls for: </span>
                  {trend.action}
                </p>
              )}
            </div>
            {signalRows
              .filter((s) => trend.signals.includes(s.id))
              .map((s) => (
                <p key={s.id} className="mb-2 text-sm">
                  <Link href={`/dashboard/signals/${s.id}`} className="text-accent underline-offset-2 hover:underline">
                    From your side: {s.statement}
                  </Link>
                </p>
              ))}
            <EvidenceList evidence={trend.evidence} rows={rows} />
          </li>
        ))}
        {report.watch.length > 0 && (
          <li className={`rounded-xl border border-edge bg-panel p-5 sm:p-6 ${report.trends.length % 2 === 0 ? 'md:col-span-2' : ''}`}>
            <h3 className="font-semibold text-ink">Worth watching next quarter</h3>
            <ul className="mt-3 max-w-3xl space-y-4">
              {report.watch.map((sign, i) => (
                <li key={i} className="space-y-1 text-[15px] leading-relaxed text-dim">
                  <p>{sign.text}</p>
                  <EvidenceList evidence={sign.evidence} rows={rows} />
                </li>
              ))}
            </ul>
          </li>
        )}
      </ol>
      <p className="text-xs text-dim">
        {`Drawn from ${report.read.toLocaleString('en-US')} articles and newsletters. A trend is only listed when it was seen in at least three different weeks.`}
      </p>
    </div>
  )
}

export default async function TrendsPage({ searchParams }: { searchParams: Promise<{ quarter?: string }> }) {
  const { quarter: asked } = await searchParams
  const now = new Date()
  const current = quarterOf(now)
  const written = await listReports()
  const quarter = isQuarter(asked) ? asked : (written[0] ?? current)
  const report = await getReport(quarter)

  const total = weeksOf(quarter).length
  const done = finishedWeeks(quarter, now).length
  const quarters = [...new Set([current, quarter, ...written])].sort().reverse()
  // A finished report stays as it is. One from before the quarter ended can be brought up to date.
  const canWrite = !report || !isComplete(report)

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl italic text-dim">Macro Trend Report</h2>
          <p className="mt-1 text-sm text-muted">
            {quarterLabel(quarter)}
            {report && !isComplete(report) && `, the first ${report.weeks.length} of ${total} weeks`}
          </p>
        </div>
        {quarters.length > 1 && (
          <nav aria-label="Quarters" className="flex flex-wrap gap-2">
            {quarters.map((q) => (
              <Link
                key={q}
                href={`/dashboard/trends?quarter=${q}`}
                aria-current={q === quarter ? 'page' : undefined}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${q === quarter ? 'border-accent text-accent' : 'border-edge text-dim hover:bg-panel-alt hover:text-ink'}`}
              >
                {quarterLabel(q)}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {!report && (
        <div className="max-w-3xl space-y-3 rounded-xl border border-edge bg-panel p-6 text-[15px] leading-relaxed text-dim">
          <p>
            This report puts the weeks of a quarter side by side, to show slow changes that no single week does. It is written by itself after the quarter ends.
          </p>
          <p>{done < total ? `${done} of ${total} weeks are over.` : 'The quarter is over, and its report has not been written yet.'}</p>
        </div>
      )}
      {canWrite && done >= 3 && (!report || done > report.weeks.length) && (
        <Can role="contentAdmin">
          <WriteButton quarter={quarter} label={done < total ? `Write ${quarterLabel(quarter)} so far` : `Write ${quarterLabel(quarter)}`} />
        </Can>
      )}
      {report && <Report report={report} />}
    </section>
  )
}
