'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'

interface SignalSortTabsProps {
  sorts: { value: string; label: string; title: string }[]
  activeSort: string
  defaultSort: string
}

/** Sort switcher for signal lists. Keeps every other query param as-is. */
export function SignalSortTabs({ sorts, activeSort, defaultSort }: SignalSortTabsProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  function hrefFor(value: string) {
    const params = new URLSearchParams(searchParams.toString())
    params.delete('page')
    if (value === defaultSort) params.delete('sort')
    else params.set('sort', value)
    const qs = params.toString()
    return `${pathname}${qs ? `?${qs}` : ''}`
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] uppercase tracking-wider text-muted">Sort</span>
      <div className="flex flex-wrap gap-1 rounded-lg bg-panel-alt p-1">
        {sorts.map((sort) => {
          const active = sort.value === activeSort
          return (
            <Link
              key={sort.value}
              href={hrefFor(sort.value)}
              title={sort.title}
              aria-current={active ? 'true' : undefined}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                active ? 'bg-panel text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              {sort.label}
            </Link>
          )
        })}
      </div>
    </div>
  )
}
