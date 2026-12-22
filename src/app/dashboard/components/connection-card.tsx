import type { ReactNode } from 'react'

export type ConnectionStatus = 'connected' | 'problem' | 'not_configured' | 'planned'

export function StatusBadge({ status }: { status: ConnectionStatus }) {
  if (status === 'connected') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sig-low/10 px-2 py-0.5 text-xs font-medium text-sig-low">
        <span className="h-1.5 w-1.5 rounded-full bg-sig-low" />
        Connected
      </span>
    )
  }
  if (status === 'problem') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sig-high/10 px-2 py-0.5 text-xs font-medium text-sig-high">
        <span className="h-1.5 w-1.5 rounded-full bg-sig-high" />
        Needs attention
      </span>
    )
  }
  if (status === 'planned') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">
        Planned
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-panel-alt px-2 py-0.5 text-xs font-medium text-muted">
      Not configured
    </span>
  )
}

export interface ConnectionCardProps {
  name: string
  /** Element id, so other pages can link straight to this card. */
  anchor?: string
  description: string
  status: ConnectionStatus
  configKeys?: string[]
  setupSteps?: string[]
  /** Keep the setup steps visible once connected (for steps each user does themselves). */
  showStepsWhenConnected?: boolean
  /** What the source doctor found wrong; replaces the "Connected" badge */
  problem?: { title: string; detail?: string } | null
  /** Shown next to the status badge, e.g. input counts */
  meta?: ReactNode
  children?: ReactNode
}

/** One integration or source: status, description, setup steps and any controls. */
export function ConnectionCard({
  name,
  anchor,
  description,
  status: configuredStatus,
  problem,
  configKeys,
  setupSteps,
  showStepsWhenConnected,
  meta,
  children,
}: ConnectionCardProps) {
  const status = configuredStatus === 'connected' && problem ? 'problem' : configuredStatus
  return (
    <div
      id={anchor}
      className={`scroll-mt-24 rounded-xl border bg-panel p-4 ${
        status === 'planned' ? 'border-dashed border-edge-dim' : 'border-edge'
      }`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className={`text-sm font-medium ${status === 'planned' ? 'text-dim' : 'text-ink'}`}>{name}</h4>
          <StatusBadge status={status} />
          {meta && <span className="text-xs text-muted">{meta}</span>}
        </div>
        <p className="mt-1 text-xs text-muted">{description}</p>
        {status === 'problem' && problem && (
          <p className="mt-2 text-xs text-dim">
            <span className="font-medium text-sig-high">{problem.title}.</span> {problem.detail}
          </p>
        )}

        {setupSteps && (status === 'not_configured' || showStepsWhenConnected) && (
          <div className="mt-3 rounded-lg border border-edge-dim bg-canvas p-3">
            <p className="mb-2 text-xs font-medium text-dim">Setup</p>
            <ol className="space-y-1.5">
              {setupSteps.map((step, i) => (
                <li key={i} className="flex gap-2 text-xs text-muted">
                  <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-panel-alt text-[10px] font-medium text-dim">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            {configKeys && (
              <div className="mt-2 flex flex-wrap gap-1 border-t border-edge-dim pt-2">
                {configKeys.map((k) => (
                  <code key={k} className="rounded bg-panel-alt px-1.5 py-0.5 text-[10px] text-dim">
                    {k}
                  </code>
                ))}
              </div>
            )}
          </div>
        )}

        {status === 'connected' && setupSteps && !showStepsWhenConnected && configKeys && (
          <p className="mt-2 text-[11px] text-dim">
            {configKeys.map((k) => (
              <code key={k} className="mr-1 rounded bg-sig-low/10 px-1 py-0.5 text-sig-low">
                {k} ✓
              </code>
            ))}
          </p>
        )}

        {children}
      </div>
    </div>
  )
}
