'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect, useRef } from 'react'

const STORAGE_KEY = 'distill-help-seen'

/** True for every role: this sits outside the part of the page that knows who is signed in */
const STEPS = [
  ['Read the Distillation', 'What happened in your market this week, why it matters to you, and what to do next.'],
  ['Look at the signals', 'Patterns in your own calls and feedback, with the evidence behind each one.'],
  ['Add what you hear', 'Paste a customer comment with + Add Feedback. It counts in the next weekly synthesis.'],
  ['Share the news', 'Publish turns the week\u2019s market news into something you can post.'],
]

/** Opens the help for the page someone is on. A short welcome shows the first time. */
export function HelpButton() {
  const inPublish = usePathname().startsWith('/dashboard/publish')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) {
      // localStorage is unavailable during SSR, so this can only be read post-mount;
      // deriving `open` during render would cause a hydration mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(true)
      localStorage.setItem(STORAGE_KEY, '1')
    }
  }, [])

  return (
    <>
      <Link
        href={inPublish ? '/dashboard/help/publish' : '/dashboard/help'}
        className="rounded-lg px-2 py-1.5 text-sm text-dim transition-colors hover:bg-panel-alt hover:text-ink"
        aria-label="Help"
      >
        ?
      </Link>
      <HelpModal open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      dialog.showModal()
    } else {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    function handleClose() {
      onClose()
    }
    dialog.addEventListener('close', handleClose)
    return () => dialog.removeEventListener('close', handleClose)
  }, [onClose])

  function handleBackdropClick(e: React.MouseEvent) {
    if (e.target === dialogRef.current) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      onClick={handleBackdropClick}
      className="m-auto w-full max-w-md rounded-xl border border-edge bg-panel p-0 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <div className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg text-ink">Welcome to Distill</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <ol className="mt-5 space-y-4 text-sm text-dim">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-wash text-xs font-medium text-accent">{i + 1}</span>
              <div>
                <p className="font-medium text-ink">{title}</p>
                <p className="mt-0.5">{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6 space-y-3 text-center">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90"
          >
            Got it
          </button>
          <Link href="/dashboard/help" onClick={onClose} className="inline-block text-sm text-accent hover:text-ink">Read the help</Link>
        </div>
      </div>
    </dialog>
  )
}
