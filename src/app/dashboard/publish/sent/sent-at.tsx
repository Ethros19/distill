'use client'

import { useSyncExternalStore } from 'react'

const never = () => () => {}

/** When it went out, in the reader's own time zone once the page is in their browser */
export function SentAt({ at, time = false }: { at: string | null; time?: boolean }) {
  const show = (timeZone?: string) => new Date(at ?? 0).toLocaleString('en-US', { dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}), timeZone })
  const text = useSyncExternalStore(never, () => show(), () => show('UTC'))
  return at ? <time dateTime={at}>{text}</time> : <>Sending now</>
}
