import Link from 'next/link'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, signals } from '@/lib/schema'
import type { Overview } from '@/lib/overview'
import { NEWS_SOURCES } from '@/lib/source-roles'

type Source = { id: string; source: string; contributor: string; feedUrl: string | null; rawContent: string; createdAt: Date }

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}\u2026` : text)

/** "TechCrunch", "The Information": who published it */
function publisher(row: Source): string {
  if (NEWS_SOURCES.includes(row.source)) return row.contributor
  if (row.source === 'linkedin') return 'LinkedIn'
  const domain = row.contributor.match(/@([^>\s]+)/)?.[1]
  return domain ?? row.contributor
}

const firstLine = (row: Source) => row.rawContent.split('\n')[0].replace(/^Call notes:\s*/, '').trim()

function MarketSources({ ids, rows }: { ids: string[]; rows: Map<string, Source> }) {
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
  const [sourceRows, signalRows] = await Promise.all([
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
    <div className="space-y-6">
      <p className="font-display text-xl leading-snug text-ink">{overview.bottomLine}</p>

      <ol className="divide-y divide-edge-dim border-t border-edge-dim">
        {overview.items.map((item, i) => {
          const signal = signalFor(item.inside)
          return (
            <li key={i} className="grid gap-x-4 gap-y-3 py-6 sm:grid-cols-[2rem_1fr]">
              <span className="font-mono text-lg text-muted" aria-hidden="true">{i + 1}</span>
              <div className="max-w-3xl space-y-3">
                <h3 className="text-base font-semibold leading-snug text-ink">{item.title}</h3>
                <p className="text-sm leading-relaxed text-dim">{item.what}</p>
                <p className="text-sm leading-relaxed text-ink">
                  <span className="font-semibold">Why it matters: </span>
                  {item.why}
                </p>
                {item.action && (
                  <p className="text-sm leading-relaxed text-accent">
                    <span className="font-semibold">Next step: </span>
                    {item.action}
                  </p>
                )}
                <div className="space-y-1 text-xs text-muted">
                  <ul className="space-y-1">
                    <MarketSources ids={item.market} rows={rows} />
                    {item.inside.length === 0 && <li>No direct link to your calls this week</li>}
                    {item.inside.flatMap((id) => {
                      const row = rows.get(id)
                      return row ? [<li key={id}><span className="font-medium">From your side</span>: {clip(firstLine(row), 70)}</li>] : []
                    })}
                  </ul>
                  {signal && (
                    <Link href={`/dashboard/signals/${signal.id}`} className="inline-block pt-1 text-dim underline-offset-2 hover:text-ink hover:underline">
                      Related internal signal: {clip(signal.statement, 90)} &rarr;
                    </Link>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      {overview.also.length > 0 && (
        <div className="border-t border-edge-dim pt-5">
          <h3 className="text-sm font-semibold text-ink">Also worth knowing</h3>
          <ul className="mt-3 max-w-3xl space-y-3">
            {overview.also.map((fact, i) => (
              <li key={i} className="text-sm leading-relaxed text-dim">
                {fact.text}
                <ul className="mt-0.5 text-xs text-muted">
                  <MarketSources ids={fact.market.slice(0, 2)} rows={rows} />
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted">
        {`Drawn from ${overview.marketRead} articles and newsletters.`}
      </p>
    </div>
  )
}
