'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

/** In the order they lead to each other: the blog post first, then what brings people to it */
const PAGES = [
  { href: '/dashboard/publish/web-page', label: 'Web page' },
  { href: '/dashboard/publish', label: 'Newsletter' },
  { href: '/dashboard/publish/linkedin', label: 'LinkedIn' },
  { href: '/dashboard/publish/paper', label: 'Daily paper' },
  { href: '/dashboard/publish/tone', label: 'Tone' },
]

/** The pages inside Publish */
export function PublishNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Publish" className="mt-2 flex gap-4 sm:mt-0 sm:gap-7">
      {PAGES.map(({ href, label }) => {
        // An issue is changed on a page of its own, inside Web page. The next, special and sent issues are inside Newsletter.
        const inside = href === '/dashboard/publish' ? [`${href}/extra`, `${href}/next`, `${href}/sent`] : [href]
        const current = pathname === href || inside.some((at) => pathname === at || pathname.startsWith(`${at}/`))
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 py-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              current ? 'border-accent font-medium text-ink' : 'border-transparent text-dim hover:text-ink'
            }`}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
