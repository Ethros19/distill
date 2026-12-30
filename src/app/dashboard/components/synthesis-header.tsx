import Link from 'next/link'
import type { Synthesis } from '@/lib/schema'
import { narrativeHtml } from '@/lib/narrative-html'
import { Can } from './can'
import { AddButtons } from './add-buttons'
import { RunFirstSynthesis } from './run-synthesis'

function formatDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  const startStr = new Date(start).toLocaleDateString('en-US', opts)
  const endStr = new Date(end).toLocaleDateString('en-US', {
    ...opts,
    year: 'numeric',
  })
  return `${startStr} \u2013 ${endStr}`
}

function formatRelativeTime(date: Date): string {
  const now = Date.now()
  const diff = now - new Date(date).getTime()
  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (hours < 24) return `${hours}h ago`
  return `${days}d ago`
}

function NarrativeProse({ markdown }: { markdown: string }) {
  // Line break after a bold title at the start of a paragraph
  const html = narrativeHtml(markdown).replace(/<p><strong>(.+?)<\/strong>\s*/g, '<p><strong>$1</strong><br />')

  return (
    <div
      className="narrative-prose max-w-3xl"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

export function SynthesisHeader({
  synthesis,
  synthesisCount = 0,
  unprocessedCount = 0,
  unsynthesizedCount = 0,
  lead,
}: {
  synthesis: Synthesis | null
  synthesisCount?: number
  unprocessedCount?: number
  unsynthesizedCount?: number
  /** The week in a sentence or two, when this run has an overview. Its stories go below. */
  lead?: string
}) {
  if (!synthesis) {
    return (
      <div className="card-elevated rounded-xl border border-edge bg-panel p-6">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-lg italic text-ink">
              Awaiting first synthesis
            </h2>
            <p className="mt-2 text-sm text-dim">
              Send feedback by email or paste it here. A synthesis runs each week
              <Can role="contentAdmin" fallback=".">, or you can run one now.</Can>
            </p>
            {(unprocessedCount > 0 || unsynthesizedCount > 0) && (
              <div className="mt-3 flex items-center gap-3 text-sm">
                {unprocessedCount > 0 && (
                  <span className="font-medium text-sig-mid">
                    <strong className="font-mono">{unprocessedCount}</strong>{' '}
                    unprocessed
                  </span>
                )}
                {unsynthesizedCount > 0 && (
                  <span className="font-medium text-sig-low">
                    <strong className="font-mono">{unsynthesizedCount}</strong>{' '}
                    unsynthesized
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="ml-4 flex shrink-0 flex-wrap items-center gap-2">
            {/* The server refuses everyone else too */}
            <Can role="contentAdmin">
              <RunFirstSynthesis />
            </Can>
            <AddButtons />
          </div>
        </div>
      </div>
    )
  }

  const dateRange = formatDateRange(synthesis.periodStart, synthesis.periodEnd)

  return (
    <div className="card-elevated rounded-xl border border-edge bg-panel p-6">
      {/* Header row */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="h-2 w-2 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-dim">
            This week
          </h3>
          <span className="font-mono text-xs text-muted">{dateRange}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              synthesis.trigger === 'manual'
                ? 'bg-accent-wash text-accent'
                : 'bg-panel-alt text-dim'
            }`}
          >
            {synthesis.trigger}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {synthesisCount > 1 && (
            <Link
              href="/dashboard/synthesis"
              className="rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
            >
              History
              <span className="ml-1 font-mono text-muted">{synthesisCount}</span>
            </Link>
          )}
          <AddButtons />
        </div>
      </div>

      {/* Narrative prose or fallback stats */}
      {lead ? (
        <p className="max-w-4xl text-pretty font-display text-2xl leading-snug text-ink">{lead}</p>
      ) : synthesis.digestMarkdown ? (
        <NarrativeProse markdown={synthesis.digestMarkdown} />
      ) : (
        <div className="flex items-center gap-6 text-sm">
          <span className="text-ink">
            <strong className="font-mono">{synthesis.signalCount}</strong>{' '}
            <span className="text-dim">signals</span>
          </span>
          <span className="text-muted">&middot;</span>
          <span className="text-ink">
            <strong className="font-mono">{synthesis.inputCount}</strong>{' '}
            <span className="text-dim">inputs</span>
          </span>
        </div>
      )}

      {/* Pending counts below narrative */}
      {(unprocessedCount > 0 || unsynthesizedCount > 0) && (
        <div className="mt-4 flex items-center gap-4 border-t border-edge-dim pt-3 text-sm">
          {unprocessedCount > 0 && (
            <span className="text-sig-mid cursor-help" title="Inputs received but not yet structured by AI.">
              <strong className="font-mono">{unprocessedCount}</strong> unprocessed
            </span>
          )}
          {unsynthesizedCount > 0 && (
            <span className="text-sig-low cursor-help" title="Inputs structured but not yet included in a synthesis.">
              <strong className="font-mono">{unsynthesizedCount}</strong> unsynthesized
            </span>
          )}
          <span className="text-xs text-muted" suppressHydrationWarning>
            {formatRelativeTime(synthesis.createdAt)}
          </span>
        </div>
      )}
    </div>
  )
}

export { formatDateRange, formatRelativeTime }
