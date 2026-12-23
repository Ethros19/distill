'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { OPEN_COOKIE, parseOpen } from '../lib/open-sections'

function remember(id: string, open: boolean) {
  const saved = document.cookie.split('; ').find((c) => c.startsWith(`${OPEN_COOKIE}=`))?.slice(OPEN_COOKIE.length + 1)
  const ids = parseOpen(saved).filter((x) => x !== id)
  if (open) ids.push(id)
  document.cookie = `${OPEN_COOKIE}=${ids.join('.')}; path=/dashboard; max-age=31536000; samesite=lax`
}

/** ok: working. problem: something needs fixing. off: not set up, or nothing in it yet. */
export type SectionHealth = 'ok' | 'problem' | 'off'

const HEALTH: Record<SectionHealth, { label: string; dot: string }> = {
  ok: { label: 'Working', dot: 'bg-sig-low' },
  problem: { label: 'Needs attention', dot: 'bg-sig-high ring-4 ring-sig-high/15' },
  off: { label: 'Not in use', dot: 'border-[1.5px] border-muted' },
}

/**
 * One row of the Sources list: what it holds, how much, and whether it works.
 * Opens to show the controls. Links to anything
 * inside it (`anchors`) open it first. Its contents load when first opened,
 * then stay, so closing it doesn't interrupt an import.
 */
export function CollapsibleSection({
  id,
  title,
  contents,
  health,
  problem,
  amount,
  latest,
  anchors = [],
  defaultOpen,
  children,
}: {
  id: string
  title: string
  /** What comes in here, in plain words */
  contents: string
  /** Left out for rows that can't be working or broken */
  health?: SectionHealth
  /** What is wrong, said on the row */
  problem?: string
  /** How much it holds, e.g. "1,378 emails" */
  amount?: string
  latest?: string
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
          className="grid w-full grid-cols-[0.625rem_minmax(0,1fr)_0.75rem] items-start gap-x-4 gap-y-1.5 px-5 py-4 text-left transition-colors hover:bg-panel-alt focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:grid-cols-[0.625rem_minmax(0,1fr)_9.5rem_0.75rem]"
        >
          <span className="flex h-6 items-center">
            {health && (
              <span title={HEALTH[health].label} className={`h-2.5 w-2.5 rounded-full ${HEALTH[health].dot}`}>
                <span className="sr-only">{HEALTH[health].label}</span>
              </span>
            )}
          </span>
          <span className="min-w-0">
            <span id={`${id}-heading`} className="block text-base font-medium text-ink">{title}</span>
            <span className="mt-0.5 block text-sm font-normal text-dim">{contents}</span>
            {problem && <span className="mt-1 block text-sm font-medium text-sig-high">{problem}</span>}
          </span>
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
            className={`mt-1.5 text-dim transition-transform motion-reduce:transition-none sm:order-last ${open ? 'rotate-90' : ''}`}
          >
            <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {(amount || latest) && (
            <span className="col-start-2 flex flex-wrap items-baseline gap-x-3 font-normal sm:col-start-3 sm:block">
              {amount && <span className="block text-sm font-medium tabular-nums text-ink sm:leading-6">{amount}</span>}
              {latest && <span className="block text-sm text-dim sm:mt-0.5">{latest}</span>}
            </span>
          )}
        </button>
      </h3>
      <div id={`${id}-content`} hidden={!open} className="space-y-3 border-t border-edge bg-canvas p-4 sm:p-5">
        {loaded && children}
      </div>
    </section>
  )
}
