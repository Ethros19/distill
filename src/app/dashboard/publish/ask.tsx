import type { ReactNode } from 'react'

/** A question asked where the button was, with its answers */
export function Ask({ question, children }: { question: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 rounded-lg border border-edge bg-panel p-4">
      <div className="text-sm text-ink">{question}</div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}
