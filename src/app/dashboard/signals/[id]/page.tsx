export const dynamic = 'force-dynamic'

import { cache } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { db } from '@/lib/db'
import { signals, inputs } from '@/lib/schema'
import { eq, inArray } from 'drizzle-orm'
import { signalStatusBadge, signalStatusLabel } from '../../components/format-utils'
import { getStreams } from '@/lib/stream-config'
import { labelFromStreams, streamBadgeStyle } from '@/lib/stream-utils'
import { strengthColor, accountReach } from '../../components/signal-card'
import { Can } from '../../components/can'
import { StatusControls } from './components/status-controls'
import { LinearPushButton } from './components/linear-push-button'
import { SignalNotes } from './components/signal-notes'
import { CopyContextButton } from './components/copy-context-button'
import { AgentHandoffPanel } from './components/agent-handoff-panel'
import { loadBriefContext, renderBriefPayload } from '@/lib/agent-brief'
import { isLinearConfigured } from '@/lib/linear'
import { getSignalAccounts } from '@/lib/account-impact'
import { formatRevenue, validEvidenceIds } from '@/lib/accounts'
import { loadExistingWork } from '@/lib/existing-work'
import { signalOrderBy } from '@/lib/signal-ranking'
import type { Metadata } from 'next'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function strengthBadge(strength: number): string {
  if (strength >= 5) return 'bg-sig-high/10 text-sig-high'
  if (strength >= 3) return 'bg-sig-mid/10 text-sig-mid'
  return 'bg-sig-low/10 text-sig-low'
}

/** Once per page view: the title and the page both need it */
const getSignal = cache(async (id: string) => {
  if (!UUID_REGEX.test(id)) return null

  const [signal] = await db
    .select()
    .from(signals)
    .where(eq(signals.id, id))

  return signal ?? null
})

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const signal = await getSignal(id)
  if (!signal) return { title: 'Signal Not Found | Distill' }
  return { title: `${signal.statement} | Distill` }
}

export default async function SignalDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const signal = await getSignal(id)
  if (!signal) notFound()

  const evidenceIds = validEvidenceIds(signal.evidence)
  const workIds = validEvidenceIds(signal.relatedWork ?? [])

  const [linearConfigured, streams, siblings, evidenceInputs, work, accountInfo, briefContext] = await Promise.all([
    isLinearConfigured(),
    getStreams(),
    // Prev/next: same synthesis, in the default impact order, then id
    db
      .select({ id: signals.id })
      .from(signals)
      .where(eq(signals.synthesisId, signal.synthesisId))
      .orderBy(...signalOrderBy('impact'), signals.id),
    evidenceIds.length > 0 ? db.select().from(inputs).where(inArray(inputs.id, evidenceIds)) : [],
    loadExistingWork(workIds),
    // Known accounts behind the evidence (empty until accounts are set up)
    getSignalAccounts(signal),
    loadBriefContext(signal),
  ])

  const currentIdx = siblings.findIndex((s) => s.id === signal.id)
  const prevSignalId = currentIdx > 0 ? siblings[currentIdx - 1].id : null
  const nextSignalId = currentIdx < siblings.length - 1 ? siblings[currentIdx + 1].id : null

  // Work already in hand, in the order it was matched
  const relatedWork = workIds.flatMap((id) => {
    const item = work.get(id)
    return item ? [{ id, ...item }] : []
  })

  const briefPayload = renderBriefPayload(briefContext, signal.agentSpec ?? null, signal.agentSpecGeneratedAt ?? null)
  const reach = accountReach(signal)

  // Build prompt-ready context block
  const contextLines: string[] = [
    `# Signal: ${signal.statement}`,
    '',
    `**Strength:** ${signal.strength}/10`,
    `**Status:** ${signalStatusLabel(signal.status)}`,
  ]
  if (reach) {
    contextLines.push(`**Accounts:** ${reach}`)
  }
  if (signal.themes && signal.themes.length > 0) {
    contextLines.push(`**Themes:** ${signal.themes.join(', ')}`)
  }
  contextLines.push('', '## Reasoning', signal.reasoning)
  if (signal.suggestedAction) {
    contextLines.push('', '## Suggested Action', signal.suggestedAction)
  }
  if (signal.notes) {
    contextLines.push('', '## Notes', signal.notes)
  }
  if (evidenceInputs.length > 0) {
    contextLines.push('', `## Supporting Evidence (${evidenceInputs.length} inputs)`)
    evidenceInputs.forEach((input, i) => {
      contextLines.push('')
      contextLines.push(`### Input ${i + 1}${input.source ? ` (${input.source})` : ''}`)
      if (input.stream) contextLines.push(`- Stream: ${labelFromStreams(streams, input.stream)}`)
      if (input.contributor) contextLines.push(`- Contributor: ${input.contributor}`)
      const accountName = accountInfo.accountNameByInput.get(input.id)
      if (accountName) contextLines.push(`- Account: ${accountName}`)
      if (input.type) contextLines.push(`- Type: ${input.type}`)
      contextLines.push('')
      contextLines.push(input.summary ?? input.rawContent)
    })
  }
  if (relatedWork.length > 0) {
    contextLines.push('', '## Work already in hand')
    relatedWork.forEach((item) => contextLines.push(`- ${item.title}${item.url ? ` (${item.url})` : ''}`))
  }
  const contextText = contextLines.join('\n')

  return (
    <div className="space-y-6">
      {/* Navigation */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {prevSignalId ? (
            <Link
              href={`/dashboard/signals/${prevSignalId}`}
              className="inline-flex items-center gap-1 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
            >
              &larr; Prev
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-muted/40">
              &larr; Prev
            </span>
          )}
          {nextSignalId ? (
            <Link
              href={`/dashboard/signals/${nextSignalId}`}
              className="inline-flex items-center gap-1 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
            >
              Next &rarr;
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-muted/40">
              Next &rarr;
            </span>
          )}
          <span className="ml-1 text-[11px] tabular-nums text-muted">
            {currentIdx + 1} / {siblings.length}
          </span>
        </div>
        <CopyContextButton context={contextText} />
      </div>

      {/* Signal header */}
      <div className="animate-fade-up">
        <div
          className={`rounded-xl border border-t-[3px] border-edge bg-panel p-6 ${strengthColor(signal.strength)}`}
        >
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-lg font-semibold leading-relaxed text-ink">
              {signal.statement}
            </h1>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${signalStatusBadge(signal.status)}`}
              >
                {signalStatusLabel(signal.status)}
              </span>
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs font-semibold ${strengthBadge(signal.strength)}`}
              >
                {signal.strength}
              </span>
            </div>
          </div>

          <Can role="contentAdmin">
            {/* Status controls */}
            <div className="mt-4">
              <StatusControls
                signalId={signal.id}
                currentStatus={signal.status}
              />
            </div>

            {/* Linear integration */}
            {linearConfigured && (
              <div className="mt-3 border-t border-edge pt-3">
                <LinearPushButton
                  signalId={signal.id}
                  existingUrl={signal.linearIssueUrl}
                />
              </div>
            )}
          </Can>
        </div>
      </div>

      {/* Reasoning */}
      <div
        className="animate-fade-up space-y-2"
        style={{ animationDelay: '80ms' }}
      >
        <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
          Reasoning
        </h2>
        <p className="max-w-3xl text-sm leading-relaxed text-dim">{signal.reasoning}</p>
      </div>

      {/* Suggested action */}
      {signal.suggestedAction && (
        <div
          className="animate-fade-up space-y-2"
          style={{ animationDelay: '140ms' }}
        >
          <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
            Suggested Action
          </h2>
          <div className="flex max-w-3xl gap-2 text-sm text-accent">
            <span className="shrink-0">&rarr;</span>
            <span>{signal.suggestedAction}</span>
          </div>
        </div>
      )}

      {/* Work already in hand */}
      {relatedWork.length > 0 && (
        <div
          className="animate-fade-up space-y-2"
          style={{ animationDelay: '155ms' }}
        >
          <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
            Work already in hand
          </h2>
          <ul className="divide-y divide-edge overflow-hidden rounded-xl border border-edge bg-panel">
            {relatedWork.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <p className="text-sm font-medium text-ink">
                  {item.url ? <a href={item.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{item.title}</a> : item.title}
                  <span className="ml-2 text-xs font-normal text-muted">{item.kind === 'document' ? 'Document' : 'Linear'}</span>
                </p>
                {item.summary && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-dim">{item.summary}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Can role="contentAdmin">
        {/* Agent handoff */}
        <div
          className="animate-fade-up space-y-2"
          style={{ animationDelay: '170ms' }}
        >
          <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
            Hand off to a coding agent
          </h2>
          {/* Keyed so moving to the next signal doesn't keep this one's brief in state */}
          <AgentHandoffPanel
            key={signal.id}
            signalId={signal.id}
            initial={briefPayload}
            linearPending={linearConfigured && !signal.linearIssueUrl}
          />
        </div>
      </Can>

      {/* Notes */}
      <div
        className="animate-fade-up space-y-2"
        style={{ animationDelay: '200ms' }}
      >
        <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
          Notes
        </h2>
        <Can role="contentAdmin" fallback={<p className="whitespace-pre-wrap text-sm text-dim">{signal.notes || 'No notes yet.'}</p>}>
          <SignalNotes signalId={signal.id} initialNotes={signal.notes} />
        </Can>
      </div>

      {/* Accounts */}
      {accountInfo.accounts.length > 0 && (
        <div
          className="animate-fade-up space-y-2"
          style={{ animationDelay: '230ms' }}
        >
          <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
            Accounts
            <span className="ml-2 font-mono text-xs normal-case text-muted">
              {reach ?? `${accountInfo.accountCount}`}
            </span>
          </h2>
          <div className="overflow-hidden rounded-xl border border-edge bg-panel">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-edge text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Account</th>
                  <th className="px-4 py-2 font-medium">Tier</th>
                  <th className="px-4 py-2 text-right font-medium">ARR</th>
                  <th className="px-4 py-2 text-right font-medium">Inputs</th>
                </tr>
              </thead>
              <tbody>
                {accountInfo.accounts.map((account) => (
                  <tr key={account.accountId} className="border-b border-edge last:border-0">
                    <td className="px-4 py-2 text-ink">{account.name}</td>
                    <td className="px-4 py-2 text-dim">{account.tier ?? '—'}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-dim">
                      {formatRevenue(account.arr)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-dim">
                      {account.inputCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">
            Impact score {(signal.impactScore ?? signal.strength).toFixed(1)}, from strength {signal.strength}, the
            number of accounts and their ARR.{' '}
            <Can role="contentAdmin">
              <Link href="/dashboard/accounts" className="underline-offset-2 hover:text-ink hover:underline">
                Manage accounts
              </Link>
            </Can>
          </p>
        </div>
      )}

      {/* Themes */}
      {signal.themes && signal.themes.length > 0 && (
        <div
          className="animate-fade-up space-y-2"
          style={{ animationDelay: '260ms' }}
        >
          <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
            Themes
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {signal.themes.map((theme) => (
              <Link
                key={theme}
                href={`/dashboard/themes/${encodeURIComponent(theme)}`}
                className="rounded-full bg-panel-alt px-2.5 py-0.5 text-[11px] font-medium text-dim transition-colors hover:text-accent"
              >
                {theme}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Evidence */}
      <div
        className="animate-fade-up space-y-3"
        style={{ animationDelay: '320ms' }}
      >
        <h2 className="text-sm font-medium uppercase tracking-wider text-dim">
          Supporting Inputs
          <span className="ml-2 font-mono text-xs text-muted">
            {evidenceInputs.length}
          </span>
        </h2>
        {(() => {
          const streamCounts = evidenceInputs.reduce((acc, input) => {
            const s = input.stream ?? 'untagged'
            acc[s] = (acc[s] || 0) + 1
            return acc
          }, {} as Record<string, number>)
          const taggedCount = evidenceInputs.filter((i) => i.stream).length
          if (taggedCount < 2) return null
          return (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-dim">Streams:</span>
              {Object.entries(streamCounts)
                .filter(([key]) => key !== 'untagged')
                .map(([key, ct]) => (
                  <span
                    key={key}
                    className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
                    style={streamBadgeStyle(streams, key)}
                  >
                    {labelFromStreams(streams, key)} ({ct})
                  </span>
                ))}
              {streamCounts['untagged'] && (
                <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-panel-alt text-dim">
                  Untagged ({streamCounts['untagged']})
                </span>
              )}
            </div>
          )
        })()}
        {evidenceInputs.length === 0 ? (
          <p className="py-4 text-center text-sm italic text-muted">
            No supporting inputs found
          </p>
        ) : (
          <div className="space-y-3">
            {evidenceInputs.map((input, i) => (
              <div
                key={input.id}
                className="animate-fade-up rounded-xl border border-edge bg-panel p-4"
                style={{ animationDelay: `${380 + Math.min(i, 6) * 60}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm leading-relaxed text-ink">
                    {input.summary ?? input.rawContent}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {input.stream && (
                      <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={streamBadgeStyle(streams, input.stream)}>
                        {labelFromStreams(streams, input.stream)}
                      </span>
                    )}
                    {input.type && (
                      <span className="rounded-full bg-panel-alt px-2 py-0.5 text-[11px] font-medium text-dim">
                        {input.type}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex items-center gap-3 text-xs text-muted">
                  <span>{input.source}</span>
                  <span>&middot;</span>
                  <span>{input.contributor}</span>
                  {accountInfo.accountNameByInput.get(input.id) && (
                    <>
                      <span>&middot;</span>
                      <span className="font-medium text-dim">
                        {accountInfo.accountNameByInput.get(input.id)}
                      </span>
                    </>
                  )}
                  <span>&middot;</span>
                  <span>
                    {new Date(input.createdAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
