import Link from 'next/link'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, signals } from '@/lib/schema'
import { loadExistingWork } from '@/lib/existing-work'
import { realStep, type Overview } from '@/lib/overview'
import { NEWS_SOURCES } from '@/lib/source-roles'
import { CARD_GRID } from './card-grid'

export type Source = { id: string; source: string; contributor: string; feedUrl: string | null; rawContent: string; createdAt: Date }

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}\u2026` : text)

/** "TechCrunch", "The Information": who published it */
function publisher(row: Source): string {
  if (NEWS_SOURCES.includes(row.source)) return row.contributor
  if (row.source === 'linkedin') return 'LinkedIn'
  const domain = row.contributor.match(/@([^>\s]+)/)?.[1]
  return domain ?? row.contributor
}

const firstLine = (row: Source) => row.rawContent.split('\n')[0].replace(/^Call notes:\s*/, '').trim()

export function MarketSources({ ids, rows }: { ids: string[]; rows: Map<string, Source> }) {
  return (
    <>
      {ids.flatMap((id) => {
        const row = rows.get(id)
        if (!row) return []
        // A newsletter's subject is often a different story from the one cited
        const label = row.source === 'email' ? (
          <>
            <span className="font-medium">{publisher(row)}</span> newsletter,{' '}
            {row.createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </>
        ) : (
          <>
            <span className="font-medium">{publisher(row)}</span>: {clip(firstLine(row), 70)}
          </>
        )
        return [
          <li key={id}>
            {row.feedUrl?.startsWith('http') ? (
              <a href={row.feedUrl} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">
                {label}
              </a>
            ) : (
              label
            )}
          </li>,
        ]
      })}
    </>
  )
}

export async function OverviewBrief({ overview, synthesisId }: { overview: Overview; synthesisId: string }) {
  const ids = [
    ...new Set([...overview.items.flatMap((i) => [...i.market, ...i.inside]), ...overview.also.flatMap((f) => f.market)]),
  ]
  const [work, sourceRows, signalRows] = await Promise.all([
    loadExistingWork(overview.items.flatMap((i) => i.documents ?? [])),
    ids.length > 0
      ? db
          .select({ id: inputs.id, source: inputs.source, contributor: inputs.contributor, feedUrl: inputs.feedUrl, rawContent: inputs.rawContent, createdAt: inputs.createdAt })
          .from(inputs)
          .where(inArray(inputs.id, ids))
      : [],
    db.select({ id: signals.id, statement: signals.statement, evidence: signals.evidence }).from(signals).where(eq(signals.synthesisId, synthesisId)),
  ])
  const rows = new Map(sourceRows.map((row) => [row.id, row]))

  /** The internal signal resting on most of the same inputs */
  const signalFor = (inside: string[]) => {
    const shared = signalRows.map((s) => ({ s, n: s.evidence.filter((id) => inside.includes(id)).length }))
    const best = shared.sort((a, b) => b.n - a.n)[0]
    return best && best.n > 0 ? best.s : null
  }

  return (
    <div className="space-y-4">
      <ol className={CARD_GRID}>
        {overview.items.map((item, i) => {
          const signal = signalFor(item.inside)
          const documents = (item.documents ?? []).flatMap((id) => work.get(id) ?? [])
          return (
            <li key={i} className="rounded-xl border border-edge bg-panel p-5 sm:p-6">
              <h3 className="flex gap-3 font-semibold leading-snug text-ink">
                {/* Most important first */}
                <span className="font-normal text-muted" aria-hidden="true">{i + 1}</span>
                <span className="text-pretty">{item.title}</span>
              </h3>
              <p className="mt-3 text-[15px] leading-relaxed text-dim">{item.what}</p>
              <div className="mb-5 mt-4 space-y-3 rounded-lg bg-panel-alt px-4 py-3 text-[15px] leading-relaxed text-ink">
                <p>
                  <span className="font-semibold">Why it matters: </span>
                  {item.why}
                </p>
                {realStep(item.action) && (
                  <p>
                    <span className="font-semibold text-accent">Next step: </span>
                    {item.action}
                  </p>
                )}
                {documents.length > 0 && (
                  <p>
                    <span className="font-semibold">Already written: </span>
                    {documents.map((d, n) => (
                      <span key={d.url}>
                        {n > 0 && '; '}
                        <a href={d.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{d.title}</a>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              <div className="border-t border-edge-dim pt-3 text-xs text-dim">
                <ul className="space-y-1">
                  <MarketSources ids={item.market} rows={rows} />
                  {item.inside.length === 0 && <li>No direct link to your calls this week</li>}
                  {item.inside.flatMap((id) => {
                    const row = rows.get(id)
                    return row ? [<li key={id}><span className="font-medium">From your side</span>: {clip(firstLine(row), 70)}</li>] : []
                  })}
                </ul>
                {signal && (
                  <Link href={`/dashboard/signals/${signal.id}`} className="mt-2 inline-block text-accent underline-offset-2 hover:underline">
                    Related internal signal: {clip(signal.statement, 90)}
                  </Link>
                )}
              </div>
            </li>
          )
        })}
        {overview.also.length > 0 && (
          // Takes the space beside the last story, or a row of its own
          <li className={`rounded-xl border border-edge bg-panel p-5 sm:p-6 ${overview.items.length % 2 === 0 ? 'md:col-span-2' : ''}`}>
            <h3 className="font-semibold text-ink">Also worth knowing</h3>
            <ul className={`mt-3 ${overview.items.length % 2 === 0 ? 'gap-x-10 md:columns-2' : ''}`}>
              {overview.also.map((fact, i) => (
                <li key={i} className="break-inside-avoid pb-4 text-[15px] leading-relaxed text-dim last:pb-0">
                  {fact.text}
                  <ul className="mt-1 text-xs">
                    <MarketSources ids={fact.market.slice(0, 2)} rows={rows} />
                  </ul>
                </li>
              ))}
            </ul>
          </li>
        )}
      </ol>

      <p className="text-xs text-dim">
        {`Drawn from ${overview.marketRead} articles and newsletters.`}
      </p>
    </div>
  )
}
