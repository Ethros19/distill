'use client'

import { useState, useRef, useEffect, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { hasRole, type Role } from '@/lib/permissions'
import { RunMessage, useRunSynthesis } from './run-synthesis'
import { SynthesisOverlay } from './synthesis-overlay'

interface Item {
  href: string
  label: string
  /** The least someone needs to see it */
  role: Role
  viewBox: string
  icon: ReactNode
}

/** About the company, not about Distill */
const COMPANY: Item[] = [
  {
    href: '/dashboard/product-context',
    label: 'Product Context',
    role: 'contentAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <path d="M8 1.75l5.5 3v6.5L8 14.25l-5.5-3v-6.5L8 1.75zM2.5 4.75L8 7.75l5.5-3M8 7.75v6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
]

const SETUP: Item[] = [
  {
    href: '/dashboard/settings',
    label: 'General',
    role: 'contentAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <path d="M6.5 1.5h3l.5 2 1.5.9 2-.5 1.5 2.6-1.5 1.5v1.5l1.5 1.5-1.5 2.6-2-.5-1.5.9-.5 2h-3l-.5-2-1.5-.9-2 .5L1 11l1.5-1.5V8L1 6.5l1.5-2.6 2 .5L6 3.5l.5-2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <circle cx="8" cy="8.25" r="2" stroke="currentColor" strokeWidth="1.2" />
      </>
    ),
  },
  {
    href: '/dashboard/settings/email',
    label: 'Email settings',
    role: 'contentAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <rect x="1.75" y="3.25" width="12.5" height="9.5" rx="1.25" stroke="currentColor" strokeWidth="1.2" />
        <path d="M2 4.5l6 4.25 6-4.25" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </>
    ),
  },
  {
    href: '/dashboard/integrations',
    label: 'Integrations',
    role: 'accountAdmin',
    viewBox: '0 0 14 14',
    icon: (
      <>
        <path d="M7 1v4M7 9v4M1 7h4M9 7h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="7" cy="7" r="1.5" stroke="currentColor" strokeWidth="1.2" />
      </>
    ),
  },
  {
    href: '/dashboard/users',
    label: 'Users',
    role: 'accountAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <circle cx="8" cy="5" r="2.75" stroke="currentColor" strokeWidth="1.2" />
        <path d="M2.5 14c.6-2.8 2.7-4.25 5.5-4.25S12.9 11.2 13.5 14" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </>
    ),
  },
]

/** What goes into Distill */
const DATA: Item[] = [
  {
    href: '/dashboard/inputs',
    label: 'Inputs',
    role: 'user',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <path d="M2 9.5h3.5l1 2h3l1-2H14M2 9.5l2-6.5h8l2 6.5V13H2V9.5z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    href: '/dashboard/sources',
    label: 'Sources',
    role: 'contentAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <circle cx="3.5" cy="12.5" r="1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M2.5 7.5a6 6 0 016 6M2.5 3a10.5 10.5 0 0110.5 10.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  {
    href: '/dashboard/accounts',
    label: 'Accounts',
    role: 'contentAdmin',
    viewBox: '0 0 16 16',
    icon: (
      <>
        <path d="M3 14V2.5h6.5V14M9.5 6.5H13V14M1.75 14h12.5M5.5 5.5H7M5.5 8.5H7M5.5 11.5H7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
]

/** Everything behind the settings icon. People who only read still get Inputs. */
export function SettingsDropdown({ role }: { role: Role }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const { running, message, run } = useRunSynthesis()
  const isCurrent = ({ href }: Item) => (href === '/dashboard/settings' ? pathname === href : pathname.startsWith(href))
  const groups = [
    { label: 'Your company', items: COMPANY.filter((i) => hasRole(role, i.role)) },
    { label: 'Settings', items: SETUP.filter((i) => hasRole(role, i.role)) },
    { label: 'Data', items: DATA.filter((i) => hasRole(role, i.role)) },
  ].filter((g) => g.items.length > 0)
  const isActive = groups.some((g) => g.items.some(isCurrent))

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    if (open) {
      document.addEventListener('mousedown', handleClick)
      document.addEventListener('keydown', handleKey)
    }
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  // Close on navigation
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-panel-alt hover:text-ink ${
          isActive ? 'text-ink' : 'text-dim'
        }`}
        aria-label="Settings and data menu"
        aria-expanded={open}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="inline-block" aria-hidden="true">
          <path d="M6.5 1.5h3l.5 2 1.5.9 2-.5 1.5 2.6-1.5 1.5v1.5l1.5 1.5-1.5 2.6-2-.5-1.5.9-.5 2h-3l-.5-2-1.5-.9-2 .5L1 11l1.5-1.5V8L1 6.5l1.5-2.6 2 .5L6 3.5l.5-2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="8" cy="8.25" r="2" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 w-56 divide-y divide-edge rounded-lg border border-edge bg-panel shadow-lg">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="py-1.5">
              <p aria-hidden="true" className="px-3 pb-1 pt-1 text-xs text-muted">{group.label}</p>
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={isCurrent(item) ? 'page' : undefined}
                  className={`flex items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-panel-alt hover:text-ink ${
                    isCurrent(item) ? 'bg-panel-alt font-medium text-ink' : 'text-dim'
                  }`}
                >
                  <svg width="14" height="14" viewBox={item.viewBox} fill="none" aria-hidden="true">
                    {item.icon}
                  </svg>
                  {item.label}
                </Link>
              ))}
            </div>
          ))}
          {hasRole(role, 'contentAdmin') && (
            <div className="py-1.5">
              <button
                type="button"
                // Stays open, or opens again, when there is something to say
                onClick={async () => setOpen(!(await run()))}
                disabled={running}
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-[3px] shrink-0">
                  <path d="M13.5 8a5.5 5.5 0 11-1.6-3.9M13.5 1.75v3h-3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>
                  Run synthesis now
                  <span className="mt-0.5 block text-xs text-muted">It also runs every Monday</span>
                </span>
              </button>
              <RunMessage message={message} className="px-3 pb-2" />
            </div>
          )}
        </div>
      )}
      <SynthesisOverlay active={running} />
    </div>
  )
}
