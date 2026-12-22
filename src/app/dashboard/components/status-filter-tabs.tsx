'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

const STORAGE_KEY = 'distill-status-filter'

interface StatusFilterTabsProps {
  tabs: { label: string; value: string | null }[]
  activeStatus: string | undefined
  period: string | undefined
  /** Non-default sort to keep when switching status */
  sort?: string
}

function buildHref(status: string | null, period: string | undefined, sort?: string) {
  const params = new URLSearchParams()
  if (period) params.set('period', period)
  if (status) params.set('status', status)
  if (sort) params.set('sort', sort)
  const qs = params.toString()
  return `/dashboard/signals${qs ? `?${qs}` : ''}`
}

export function StatusFilterTabs({ tabs, activeStatus, period, sort }: StatusFilterTabsProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  // Restore saved filter on mount when no status param in URL
  useEffect(() => {
    if (!searchParams.has('status')) {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved) {
        router.replace(buildHref(saved, period, sort))
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-panel-alt p-1">
      {tabs.map((tab) => {
        const active = activeStatus === (tab.value ?? undefined)
        return (
          <Link
            key={tab.label}
            href={buildHref(tab.value, period, sort)}
            onClick={() => {
              if (tab.value) {
                localStorage.setItem(STORAGE_KEY, tab.value)
              } else {
                localStorage.removeItem(STORAGE_KEY)
              }
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'bg-panel text-ink shadow-sm'
                : 'text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
  )
}
