'use client'

import Link from 'next/link'
import { useState } from 'react'
import { INTRO_COOKIE } from './intro-cookie'
import { Pipeline } from './pipeline'

/** Open until someone closes it, then closed for them in this browser */
export function PublishIntro({ admin, startOpen }: { admin: boolean; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen)
  return (
    <details
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open
        if (now === open) return
        setOpen(now)
        document.cookie = `${INTRO_COOKIE}=${now ? 'open' : 'closed'}; path=/dashboard; max-age=31536000; samesite=lax`
      }}
      className="group rounded-xl border border-edge bg-panel"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3.5 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" className="shrink-0 text-dim transition-transform group-open:rotate-90 motion-reduce:transition-none">
          <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-sm font-medium text-ink">How Publish works</span>
        <span className="hidden text-sm text-dim group-open:hidden sm:inline">One week of market news, shared in three places</span>
      </summary>
      <div className="px-5 pb-5 pt-1">
        <Pipeline admin={admin} />
        <Link href="/dashboard/help/publish" className="mt-4 inline-block text-sm text-accent hover:text-ink">Read the Publish help</Link>
      </div>
    </details>
  )
}
