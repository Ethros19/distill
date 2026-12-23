'use client'

import { useEffect, useRef, type ReactNode } from 'react'

/** What came of something a person did. `at` is where they did it, so it shows there and not somewhere off the screen. */
export interface NoteState {
  at: string
  text: string
  bad?: boolean
}

/** Brings what is in it clear of the bars at the top and bottom of the screen, each time `when` changes */
export function InView({ when, children }: { when: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (when) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [when])
  return <div ref={ref} className="scroll-mb-20 scroll-mt-28">{children}</div>
}

export function Note({ note, at }: { note: NoteState | null; at: string }) {
  if (note?.at !== at) return null
  return (
    <InView when={note}>
      {note.bad ? (
        <p role="alert" className="rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{note.text}</p>
      ) : (
        <p role="status" className="rounded-lg bg-panel-alt px-3 py-2 text-sm text-ink">{note.text}</p>
      )}
    </InView>
  )
}
