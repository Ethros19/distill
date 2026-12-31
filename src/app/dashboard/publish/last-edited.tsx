import type { LastEdit } from '@/lib/last-edit'
import { SentAt } from './sent/sent-at'

/** Who changed an issue last, and when. Nothing when Distill can't tell. */
export function LastEdited({ last }: { last: LastEdit | undefined }) {
  if (!last) return null
  return (
    <span className="inline-block rounded-full border border-edge bg-panel px-3 py-1 text-xs text-dim">
      Last edited{last.by && <> by <span className="font-medium text-ink">{last.by === 'distill' ? 'Distill' : last.by.name}</span>,</>} <SentAt at={last.at} time />
    </span>
  )
}
