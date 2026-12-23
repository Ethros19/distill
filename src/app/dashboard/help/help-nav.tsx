'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const PAGES = [
  { href: '/dashboard/help', label: 'Distill' },
  { href: '/dashboard/help/publish', label: 'Publish' },
]

/** The two help pages, in tabs like the ones in Publish */
export function HelpNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Help" className="mt-2 flex gap-4 sm:mt-0 sm:gap-7">
      {PAGES.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? 'page' : undefined}
          className={`-mb-px whitespace-nowrap border-b-2 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
            pathname === href ? 'border-accent font-medium text-ink' : 'border-transparent text-dim hover:text-ink'
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
