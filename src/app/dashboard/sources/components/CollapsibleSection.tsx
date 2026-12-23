'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { OPEN_COOKIE, parseOpen } from '../lib/open-sections'

function remember(id: string, open: boolean) {
  const saved = document.cookie.split('; ').find((c) => c.startsWith(`${OPEN_COOKIE}=`))?.slice(OPEN_COOKIE.length + 1)
  const ids = parseOpen(saved).filter((x) => x !== id)
  if (open) ids.push(id)
  document.cookie = `${OPEN_COOKIE}=${ids.join('.')}; path=/dashboard; max-age=31536000; samesite=lax`
}

/**
 * A part of the Sources page that folds down to one line. Links to anything
 * inside it (`anchors`) open it first. Its contents load when first opened,
 * then stay, so closing it doesn't interrupt an import.
 */
export function CollapsibleSection({
  id,
  title,
  blurb,
  summary,
  attention,
  anchors = [],
  defaultOpen,
  children,
}: {
  id: string
  title: string
  blurb?: string
  summary?: string
  /** Shown in red, open or closed */
  attention?: string
  anchors?: string[]
  defaultOpen: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [loaded, setLoaded] = useState(defaultOpen)
  const targets = [id, ...anchors].join(' ')

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const reveal = (hash: string) => {
      const target = hash.slice(1)
      if (!target || !targets.split(' ').includes(target)) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        setLoaded(true)
        setOpen(true)
        // Once the contents are on the page
        timer = setTimeout(() => document.getElementById(target)?.scrollIntoView({ block: 'start' }), 50)
      })
    }
    const onHash = () => reveal(window.location.hash)
    // In-app links change the address without a hashchange event
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href*="#"]')
      if (link instanceof HTMLAnchorElement && link.pathname === window.location.pathname) reveal(link.hash)
    }
    onHash()
    window.addEventListener('hashchange', onHash)
    document.addEventListener('click', onClick, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('click', onClick, true)
    }
  }, [targets])

  function toggle() {
    setOpen(!open)
    setLoaded(true)
    remember(id, !open)
  }

  return (
    <section id={id} className="scroll-mt-24" aria-labelledby={`${id}-heading`}>
      <h3>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={`${id}-content`}
          className="flex w-full items-center gap-3 rounded-xl border border-edge bg-panel px-4 py-3 text-left transition-colors hover:bg-panel-alt"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
            className={`shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          >
            <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <span id={`${id}-heading`} className="text-sm font-medium text-ink">{title}</span>
            <span className="text-xs font-normal text-muted">
              {attention && <span className="font-medium text-sig-high">{attention}</span>}
              {attention && summary && ' · '}
              {summary}
            </span>
          </span>
        </button>
      </h3>
      <div id={`${id}-content`} hidden={!open} className="space-y-3 pt-3">
        {blurb && <p className="text-xs text-muted">{blurb}</p>}
        {loaded && children}
      </div>
    </section>
  )
}
