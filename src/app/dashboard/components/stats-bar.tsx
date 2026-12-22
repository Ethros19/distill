'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

export interface StatItem {
  label: string
  value: number
  period: string
  highlight?: boolean
}

export function StatsBar({ stats }: { stats: StatItem[] }) {
  const searchParams = useSearchParams()
  const activePeriod = searchParams.get('period')

  return (
    <div className="flex items-center">
      {stats.map((stat, i) => {
        const isActive = activePeriod === stat.period
        const params = new URLSearchParams()
        if (!isActive) params.set('period', stat.period)
        const status = searchParams.get('status')
        if (status) params.set('status', status)
        const qs = params.toString()
        const href = `/dashboard/signals${qs ? `?${qs}` : ''}`

        return (
          <Link
            key={stat.label}
            href={href}
            className={`flex min-w-0 flex-1 flex-col items-center justify-center py-2 sm:flex-row sm:gap-2 sm:py-3 transition-colors ${
              i > 0 ? 'border-l border-edge-dim' : ''
            } ${isActive ? 'bg-accent-wash' : 'hover:bg-panel-alt'}`}
          >
            <span
              className={`font-mono text-sm font-semibold tabular-nums ${
                isActive || stat.highlight ? 'text-accent' : 'text-ink'
              }`}
            >
              {stat.value}
            </span>
            <span
              className={`whitespace-nowrap text-[11px] sm:text-xs ${isActive ? 'text-accent' : 'text-dim'}`}
            >
              {stat.label}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
