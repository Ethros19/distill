'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PageBehind } from '@/lib/issues'
import { Note, type NoteState } from './note'

const list = (titles: string[]) => titles.map((t) => `\u201c${t}\u201d`).join(' and ')

/** Loud on purpose: readers of the page are seeing something other than the newsletter */
export function PageBehindNotice({ behind, isPublic, special }: { behind: PageBehind | null; isPublic: boolean; /** The id of a special issue, when it is about that one */ special?: string }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [working, setWorking] = useState(false)
  const [note, setNote] = useState<NoteState | null>(null)
  const busy = working || refreshing

  async function rebuild() {
    setWorking(true)
    setNote(null)
    try {
      const res = await fetch('/api/settings/newsletter-page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(special ? { action: 'publish', id: special } : { action: 'rebuild' }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error)
      setNote({ at: 'rebuild', text: `The web page now matches your ${special ? 'special issue' : 'newsletter'}.${isPublic ? ' Readers may see it a minute or two from now.' : ''}` })
      startRefresh(() => router.refresh())
    } catch (e) {
      setNote({ at: 'rebuild', text: (e instanceof Error && e.message) || 'Something went wrong. Try again.', bad: true })
    } finally {
      setWorking(false)
    }
  }

  if (!behind) return <Note note={note} at="rebuild" />
  const { headline, changed, onPage, extra } = behind
  return (
    <div className="space-y-3">
      <div role="status" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-xl bg-accent p-5 text-white">
        <div className="min-w-0 max-w-[70ch] flex-1 basis-80">
          <h3 className="text-lg font-semibold">The web page doesn&apos;t match your {special ? 'special issue' : 'newsletter'}</h3>
          <p className="mt-1 text-sm">
            {changed && `The ${special ? 'special issue' : 'newsletter'} changed after it was published. `}
            {extra.length > 0 && `The page leads with ${list(extra.map((e) => e.headline))}, which was never your newsletter. `}
            {onPage ? (
              <>
                {changed ? 'Rebuild it to update' : 'Rebuild it to lead with'} {list([headline])}
                {extra.length > 0 && ` and take the other ${extra.length === 1 ? 'one' : 'ones'} off`}.
              </>
            ) : (
              <>Rebuild it to take {extra.length === 1 ? 'that one' : 'those'} off. {list([headline])} goes on when you send it.</>
            )}
          </p>
        </div>
        <button onClick={rebuild} disabled={busy} className="rounded-lg bg-white px-6 py-3 text-base font-semibold text-accent hover:opacity-90 disabled:opacity-60">
          {busy ? 'Rebuilding\u2026' : 'Rebuild the page'}
        </button>
      </div>
      <Note note={note} at="rebuild" />
    </div>
  )
}
