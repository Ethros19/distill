import Link from 'next/link'
import type { Signal } from '@/lib/schema'
import { Can } from './can'
import { SignalStatusDropdown } from './signal-status-dropdown'
import { CopyContextButton } from '../signals/[id]/components/copy-context-button'
import { InlineNotes } from './inline-notes'
import { signalStatusBadge, signalStatusLabel } from './format-utils'
import { formatRevenue } from '@/lib/revenue'

export function strengthColor(strength: number): string {
  if (strength >= 5) return 'border-l-sig-high'
  if (strength >= 3) return 'border-l-sig-mid'
  return 'border-l-sig-low'
}

function strengthBadge(strength: number): string {
  if (strength >= 5) return 'bg-sig-high/10 text-sig-high'
  if (strength >= 3) return 'bg-sig-mid/10 text-sig-mid'
  return 'bg-sig-low/10 text-sig-low'
}

/** "3 accounts · $420K ARR", or null when no known account is behind the signal. */
export function accountReach(signal: Pick<Signal, 'accountCount' | 'arrTotal'>): string | null {
  const count = signal.accountCount ?? 0
  if (count <= 0) return null
  const arr = Number(signal.arrTotal ?? 0)
  const accounts = `${count} account${count === 1 ? '' : 's'}`
  return arr > 0 ? `${accounts} · ${formatRevenue(arr)} ARR` : accounts
}

function buildContext(signal: Signal): string {
  const lines: string[] = [
    `# Signal: ${signal.statement}`,
    '',
    `**Strength:** ${signal.strength}/10`,
    `**Status:** ${signalStatusLabel(signal.status)}`,
  ]
  const reach = accountReach(signal)
  if (reach) lines.push(`**Accounts:** ${reach}`)
  if (signal.themes && signal.themes.length > 0) {
    lines.push(`**Themes:** ${signal.themes.join(', ')}`)
  }
  lines.push('', '## Reasoning', signal.reasoning)
  if (signal.suggestedAction) {
    lines.push('', '## Suggested Action', signal.suggestedAction)
  }
  if (signal.notes) {
    lines.push('', '## Notes', signal.notes)
  }
  lines.push('', `*${signal.evidence.length} supporting input${signal.evidence.length !== 1 ? 's' : ''} — open signal detail for full evidence.*`)
  return lines.join('\n')
}

export function SignalCard({ signal }: { signal: Signal }) {
  return (
    <div
      className={`rounded-xl border border-edge border-l-[3px] bg-panel p-5 ${strengthColor(signal.strength)}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium leading-snug text-ink">
          <Link
            href={`/dashboard/signals/${signal.id}`}
            className="hover:text-accent transition-colors"
          >
            {signal.statement}
          </Link>
        </h3>
        <div className="flex shrink-0 items-center gap-2">
          <Can
            role="contentAdmin"
            fallback={
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${signalStatusBadge(signal.status)}`}>
                {signalStatusLabel(signal.status)}
              </span>
            }
          >
            <SignalStatusDropdown signalId={signal.id} status={signal.status} />
          </Can>
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs font-semibold ${strengthBadge(signal.strength)}`}
          >
            {signal.strength}
          </span>
        </div>
      </div>

      <p className="mt-2.5 text-sm leading-relaxed text-dim">
        {signal.reasoning}
      </p>

      <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span>
          {signal.evidence.length} supporting input
          {signal.evidence.length !== 1 ? 's' : ''}
        </span>
        {accountReach(signal) && (
          <span
            className="rounded-full bg-accent/10 px-2 py-0.5 font-medium text-accent"
            title="Known accounts behind this signal's evidence, and their combined ARR"
          >
            {accountReach(signal)}
          </span>
        )}
      </p>

      {signal.suggestedAction && (
        <div className="mt-3 flex gap-2 text-sm text-accent">
          <span className="shrink-0">&rarr;</span>
          <span>{signal.suggestedAction}</span>
        </div>
      )}

      <div className="mt-3 flex items-end justify-between">
        {signal.themes && signal.themes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {signal.themes.map((theme) => (
              <span
                key={theme}
                className="rounded-full bg-panel-alt px-2.5 py-0.5 text-[11px] font-medium text-dim"
              >
                {theme}
              </span>
            ))}
          </div>
        ) : (
          <div />
        )}
        <CopyContextButton context={buildContext(signal)} />
      </div>

      <Can role="contentAdmin" fallback={signal.notes && <p className="mt-3 border-t border-edge-dim pt-3 text-xs italic text-dim">Note: {signal.notes}</p>}>
        <InlineNotes signalId={signal.id} initialNotes={signal.notes} />
      </Can>
    </div>
  )
}
