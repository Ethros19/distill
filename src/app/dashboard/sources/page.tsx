export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { cookies } from 'next/headers'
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
import { CollapsibleSection } from './components/CollapsibleSection'
import { OPEN_COOKIE, parseOpen } from './lib/open-sections'
import { SourceDoctor } from './components/SourceDoctor'
import { countLinearWaiting } from '@/lib/linear-import'
import { openProblem } from '@/lib/source-doctor/types'
import { SuggestedSources } from './components/SuggestedSources'
import { GranolaFoldersEditor } from './components/GranolaFoldersEditor'
import { LinearImport } from './components/LinearImport'
import { GranolaSyncButton } from './components/GranolaSyncButton'

function timeAgo(date: Date): string {
  const hours = Math.round((Date.now() - date.getTime()) / 3_600_000)
  if (hours < 1) return 'in the past hour'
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

const inputsLine = ({ n, last }: { n: number; last: Date | null }) =>
  `${n.toLocaleString()} input${n === 1 ? '' : 's'}${last ? ` · latest ${timeAgo(last)}` : ''}`

function connectionMeta(connection: SourceConnection, stats: IntakeStats): string | undefined {
  if (connection.status === 'planned') return undefined
  const { n, last } = statsFor(stats, connection.inputSources)
  if (n === 0) return connection.status === 'connected' ? 'No inputs yet' : undefined
  return inputsLine({ n, last })
}

const amountOf = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const latestOf = (last: Date | null) => (last ? `Latest ${timeAgo(last)}` : undefined)

/** "A, B, C and 24 more" */
function someOf(names: string[], show = 3): string {
  if (names.length > show) return `${names.slice(0, show).join(', ')} and ${names.length - show} more`
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
}

/** The connections that aren't feeds: what each row says it holds, and what to count */
const TYPE_ROWS: { type: ConnectionType; contents: string; unit: string }[] = [
  { type: 'calls', contents: 'Meeting notes from Granola', unit: 'call' },
  { type: 'email', contents: 'Newsletters and mail sent to your intake address, and LinkedIn posts you forward', unit: 'email' },
  { type: 'work', contents: 'Issues, comments and customer requests from Linear', unit: 'update' },
]

export default async function SourcesPage() {
  const [feeds, intakeRows, connections, report, streams, linearWaiting, jar] = await Promise.all([
    db
      .select({
        id: feedSources.id,
        createdAt: feedSources.createdAt,
        name: feedSources.name,
        url: feedSources.url,
        category: feedSources.category,
        topics: feedSources.topics,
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
    cookies(),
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
  const open = parseOpen(jar.get(OPEN_COOKIE)?.value)
  const feedsOn = feeds.filter((f) => f.enabled)
  const feedsOff = feeds.length - feedsOn.length
  const brokenFeeds = feedsOn.filter((f) => f.lastError).map((f) => f.name)
  const biggestFeeds = [...feedsOn].sort((a, b) => b.inputCount - a.inputCount).map((f) => f.name)
  const articles = statsFor(stats, ['rss'])
  const feedProblem = brokenFeeds.length
    ? `${brokenFeeds.length} of ${amountOf(feedsOn.length, 'feed')} not working: ${someOf(brokenFeeds)}`
    : openProblem(report, 'feeds')?.title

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

      <SourceDoctor initialReport={report} feedsOn={feedsOn.map((f) => f.id)} />

      <div className="divide-y divide-edge overflow-clip rounded-xl border border-edge bg-panel">
      {TYPE_ROWS.map(({ type, contents, unit }) => {
        const group = connections.filter((c) => c.type === type && c.status !== 'planned')
        if (group.length === 0) return null
        const on = group.filter((c) => c.status === 'connected')
        const total = statsFor(stats, [...new Set(group.flatMap((c) => c.inputSources))])
        const problem = on.length ? openProblem(report, type) : null
        return (
          <CollapsibleSection
            key={type}
            id={`type-${type}`}
            title={CONNECTION_TYPE_LABELS[type].label}
            contents={contents}
            health={problem ? 'problem' : on.length ? 'ok' : 'off'}
            problem={problem?.title}
            amount={on.length || total.n ? amountOf(total.n, unit) : 'Not set up'}
            latest={latestOf(total.last)}
            anchors={group.map((c) => c.id)}
            defaultOpen={open.includes(`type-${type}`)}
          >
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
          </CollapsibleSection>
        )
      })}

      <CollapsibleSection
        id="feeds"
        title="Feeds"
        contents={
          biggestFeeds.length
            ? `Articles from ${someOf(biggestFeeds)}${feedsOff ? `. ${feedsOff} switched off.` : ''}`
            : 'News and articles from the sites you choose'
        }
        health={feedProblem ? 'problem' : feedsOn.length ? 'ok' : 'off'}
        problem={feedProblem}
        amount={articles.n || feeds.length ? amountOf(articles.n, 'article') : 'None added'}
        latest={latestOf(articles.last)}
        anchors={feeds.map((f) => `feed-${f.id}`)}
        defaultOpen={open.includes('feeds')}
      >
        <SuggestedSources />
        <SourcesClient feeds={feeds} activeStreamCount={activeStreams.size} />
      </CollapsibleSection>

      <CollapsibleSection
        id="manual"
        title="Manual"
        contents="Text and links you add yourself"
        health={manual.n > 0 ? 'ok' : 'off'}
        amount={manual.n > 0 ? amountOf(manual.n, 'item') : 'None added'}
        latest={latestOf(manual.last)}
        defaultOpen={open.includes('manual')}
      >
        <div className="rounded-xl border border-edge bg-panel p-4 text-xs text-muted">
          {manual.n > 0
            ? `${manual.n.toLocaleString()} pasted or linked input${manual.n === 1 ? '' : 's'}${manual.last ? `, last ${timeAgo(manual.last)}` : ''}.`
            : 'Nothing added by hand yet.'}{' '}
          Use <span className="text-dim">+ Add Feedback</span> or <span className="text-dim">+ Add Source</span> on the dashboard.
        </div>
      </CollapsibleSection>

      {planned.length > 0 && (
        <CollapsibleSection
          id="planned"
          title="Coming later"
          contents={someOf(planned.map((c) => c.name))}
          anchors={planned.map((c) => c.id)}
          defaultOpen={open.includes('planned')}
        >
          <div className="space-y-2">
            {planned.map((c) => (
              <ConnectionCard key={c.id} anchor={c.id} {...c} />
            ))}
          </div>
        </CollapsibleSection>
      )}
      </div>
    </div>
  )
}
