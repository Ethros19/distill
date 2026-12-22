export const dynamic = 'force-dynamic'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { db } from '@/lib/db'
import { feedSources, inputs } from '@/lib/schema'
import { eq, desc, sql, max, count } from 'drizzle-orm'
import { getStreams } from '@/lib/stream-config'
import { categoryToStream } from '@/lib/stream-utils'
import {
  CONNECTION_TYPE_LABELS,
  getSourceConnections,
  type ConnectionType,
  type SourceConnection,
} from '@/lib/source-connections'
import { getLastReport } from '@/lib/source-doctor/run'
import { ConnectionCard } from '../components/connection-card'
import { SourcesClient } from './components/SourcesClient'
import { SourceDoctor } from './components/SourceDoctor'
import { countLinearWaiting } from '@/lib/linear-import'
import { openProblem } from '@/lib/source-doctor/types'
import { SuggestedSources } from './components/SuggestedSources'
import { GranolaFoldersEditor } from './components/GranolaFoldersEditor'
import { LinearImport } from './components/LinearImport'
import { GranolaSyncButton } from './components/GranolaSyncButton'

function timeAgo(date: Date): string {
  const hours = Math.round((Date.now() - date.getTime()) / 3_600_000)
  if (hours < 1) return 'within the hour'
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)} days ago`
}

type IntakeStats = Map<string, { n: number; last: Date | null }>

function statsFor(stats: IntakeStats, sources: string[]): { n: number; last: Date | null } {
  let n = 0
  let last: Date | null = null
  for (const s of sources) {
    const row = stats.get(s)
    if (!row) continue
    n += row.n
    if (row.last && (!last || row.last > last)) last = row.last
  }
  return { n, last }
}

function Section({ id, title, blurb, children }: { id: string; title: string; blurb?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3" aria-labelledby={`${id}-heading`}>
      <div>
        <h3 id={`${id}-heading`} className="text-xs font-medium uppercase tracking-wider text-dim">
          {title}
        </h3>
        {blurb && <p className="mt-0.5 text-xs text-muted">{blurb}</p>}
      </div>
      {children}
    </section>
  )
}

function connectionMeta(connection: SourceConnection, stats: IntakeStats): string | undefined {
  if (connection.status === 'planned') return undefined
  const { n, last } = statsFor(stats, connection.inputSources)
  if (n === 0) return connection.status === 'connected' ? 'No inputs yet' : undefined
  return `${n.toLocaleString()} input${n === 1 ? '' : 's'}${last ? ` · last ${timeAgo(last)}` : ''}`
}

const TYPE_ORDER: ConnectionType[] = ['calls', 'email', 'work']

export default async function SourcesPage() {
  const [feeds, intakeRows, connections, report, streams, linearWaiting] = await Promise.all([
    db
      .select({
        id: feedSources.id,
        createdAt: feedSources.createdAt,
        name: feedSources.name,
        url: feedSources.url,
        category: feedSources.category,
        enabled: feedSources.enabled,
        lastPolledAt: feedSources.lastPolledAt,
        lastError: feedSources.lastError,
        inputCount: sql<number>`count(${inputs.id})::int`,
      })
      .from(feedSources)
      .leftJoin(inputs, eq(inputs.feedSourceId, feedSources.id))
      .groupBy(feedSources.id)
      .orderBy(desc(feedSources.createdAt)),
    db
      .select({ source: inputs.source, n: count(), last: max(inputs.createdAt) })
      .from(inputs)
      .groupBy(inputs.source),
    getSourceConnections(),
    getLastReport(),
    getStreams(),
    countLinearWaiting(),
  ])

  const stats: IntakeStats = new Map(
    intakeRows.map((r) => [r.source, { n: r.n, last: r.last ? new Date(r.last) : null }]),
  )

  // Count streams with at least one healthy source
  const activeStreams = new Set<string>()
  for (const feed of feeds) {
    if (feed.enabled && !feed.lastError && feed.lastPolledAt && feed.category) {
      const stream = categoryToStream(streams, feed.category)
      if (stream) activeStreams.add(stream)
    }
  }

  const connected = connections.filter((c) => c.status === 'connected').length
  const planned = connections.filter((c) => c.status === 'planned')
  const manual = statsFor(stats, ['paste', 'url'])

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-xl tracking-tight text-ink">Sources</h2>
            <span className="rounded bg-edge px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted">
              Data
            </span>
          </div>
          <Link href="/dashboard/inputs" className="text-sm text-accent transition-colors hover:text-ink">
            View Inputs &rarr;
          </Link>
        </div>
        <p className="text-sm text-dim">
          Everything that feeds Distill, by type: {connected} connection{connected === 1 ? '' : 's'} and{' '}
          {feeds.length} RSS feed{feeds.length === 1 ? '' : 's'}.
        </p>
      </div>

      <SourceDoctor initialReport={report} />

      {TYPE_ORDER.map((type) => {
        const group = connections.filter((c) => c.type === type && c.status !== 'planned')
        if (group.length === 0) return null
        return (
          <Section key={type} id={`type-${type}`} title={CONNECTION_TYPE_LABELS[type].label} blurb={CONNECTION_TYPE_LABELS[type].blurb}>
            <div className="space-y-2">
              {group.map((c) => (
                <ConnectionCard key={c.id} anchor={c.id} {...c} problem={openProblem(report, c.type)} meta={connectionMeta(c, stats)}>
                  {c.id === 'linear' && c.status === 'connected' && <LinearImport waiting={linearWaiting} />}
                  {c.id === 'granola' && (
                    <div className="mt-3 space-y-3">
                      {c.status === 'connected' && <GranolaSyncButton />}
                      <GranolaFoldersEditor />
                    </div>
                  )}
                </ConnectionCard>
              ))}
            </div>
          </Section>
        )
      })}

      <Section id="feeds" title="Feeds" blurb="RSS and Atom feeds for industry and market context, polled daily.">
        <SuggestedSources />
        <SourcesClient feeds={feeds} activeStreamCount={activeStreams.size} />
      </Section>

      <Section id="manual" title="Manual" blurb="Added by hand from the dashboard.">
        <div className="rounded-xl border border-edge bg-panel p-4 text-xs text-muted">
          {manual.n > 0
            ? `${manual.n.toLocaleString()} pasted or linked input${manual.n === 1 ? '' : 's'}${manual.last ? `, last ${timeAgo(manual.last)}` : ''}.`
            : 'Nothing added by hand yet.'}{' '}
          Use <span className="text-dim">+ Add Feedback</span> or <span className="text-dim">+ Add Source</span> on the dashboard.
        </div>
      </Section>

      {planned.length > 0 && (
        <Section id="planned" title="Coming later">
          <div className="space-y-2">
            {planned.map((c) => (
              <ConnectionCard key={c.id} anchor={c.id} {...c} />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
