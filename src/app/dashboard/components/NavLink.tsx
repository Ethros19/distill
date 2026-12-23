'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export default function NavLink({
  href,
  exact = false,
  children,
}: {
  href: string
  exact?: boolean
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const isActive = exact ? pathname === href : pathname.startsWith(href)

  // On a narrow screen the menu can scroll sideways, so bring the current page into view
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (isActive) ref.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [isActive])

  return (
    <Link
      ref={ref}
      href={href}
      className={`shrink-0 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-panel-alt hover:text-ink ${
        isActive ? 'text-ink' : 'text-dim'
      }`}
    >
      {children}
    </Link>
  )
}
