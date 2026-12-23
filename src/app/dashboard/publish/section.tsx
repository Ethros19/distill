import type { ReactNode } from 'react'

export function Section({ title, titleId, help, helpId, children }: { title: string; titleId: string; help: ReactNode; helpId?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={titleId} className="space-y-4">
      <div>
        <h3 id={titleId} className="text-lg font-medium text-ink">{title}</h3>
        <p id={helpId} className="mt-0.5 max-w-3xl text-sm text-dim">{help}</p>
      </div>
      {children}
    </section>
  )
}
