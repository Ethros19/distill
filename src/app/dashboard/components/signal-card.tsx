import Link from 'next/link'
import type { Signal } from '@/lib/schema'
import { Can } from './can'
import { SignalStatusDropdown } from './signal-status-dropdown'
import { CopyContextButton } from '../signals/[id]/components/copy-context-button'
import { InlineNotes } from './inline-notes'
import { signalStatusBadge, signalStatusLabel } from './format-utils'
import { formatRevenue } from '@/lib/revenue'

export function strengthColor(strength: number): string {
  if (strength >= 5) return 'border-t-sig-high'
  if (strength >= 3) return 'border-t-sig-mid'
  return 'border-t-sig-low'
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
  const reach = accountReach(signal)
  return (
    <div className={`flex h-full flex-col rounded-xl border border-t-[3px] border-edge bg-panel p-5 sm:p-6 ${strengthColor(signal.strength)}`}>
      <div className="flex items-center justify-between gap-3 text-xs text-dim">
        <p className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 font-semibold ${strengthBadge(signal.strength)}`}>Strength {signal.strength}</span>
          <span>
            {signal.evidence.length} supporting input{signal.evidence.length !== 1 ? 's' : ''}
          </span>
          {reach && (
            <span
              className="rounded-full bg-accent/10 px-2 py-0.5 font-medium text-accent"
              title="Known accounts behind this signal's evidence, and their combined ARR"
            >
              {reach}
            </span>
          )}
        </p>
        <Can
          role="contentAdmin"
          fallback={
            <span className={`shrink-0 rounded-full px-2 py-0.5 font-medium ${signalStatusBadge(signal.status)}`}>
              {signalStatusLabel(signal.status)}
            </span>
          }
        >
          <SignalStatusDropdown signalId={signal.id} status={signal.status} />
        </Can>
      </div>

      <h3 className="mt-3 text-pretty font-semibold leading-snug text-ink">
        <Link href={`/dashboard/signals/${signal.id}`} className="transition-colors hover:text-accent">
          {signal.statement}
        </Link>
      </h3>

      <p className="mt-3 text-[15px] leading-relaxed text-dim">{signal.reasoning}</p>

      {signal.suggestedAction && (
        <p className="mt-4 rounded-lg bg-panel-alt px-4 py-3 text-[15px] leading-relaxed text-ink">
          <span className="font-semibold text-accent">Next step: </span>
          {signal.suggestedAction}
        </p>
      )}

      <div className="mt-auto pt-5">
        <div className="flex items-end justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {signal.themes?.map((theme) => (
              <span key={theme} className="rounded-full bg-panel-alt px-2.5 py-0.5 text-[11px] font-medium text-dim">
                {theme.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
          <CopyContextButton context={buildContext(signal)} />
        </div>

        <Can role="contentAdmin" fallback={signal.notes && <p className="mt-3 border-t border-edge-dim pt-3 text-xs italic text-dim">Note: {signal.notes}</p>}>
          <InlineNotes signalId={signal.id} initialNotes={signal.notes} />
        </Can>
      </div>
    </div>
  )
}
