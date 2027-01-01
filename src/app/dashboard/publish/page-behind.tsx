'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Note } from './note'
import { post, useAct } from './use-act'

/** Loud on purpose: readers of the page are seeing an older version than the one here. behind: null when they match. */
export function PageBehindNotice({ behind, isPublic }: { behind: { id: string; headline: string } | null; isPublic: boolean }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const act = useAct((body) => post('/api/settings/newsletter-page', body), () => startRefresh(() => router.refresh()), refreshing)

  if (!behind) return <Note note={act.note} at="update" />
  return (
    <div className="space-y-3">
      <div role="status" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-xl bg-accent p-5 text-white">
        <div className="min-w-0 max-w-[70ch] flex-1 basis-80">
          <h3 className="text-lg font-semibold">Your web page shows an older version</h3>
          <p className="mt-1 text-sm">&ldquo;{behind.headline}&rdquo; changed after it was published. Update the page so readers get your latest words.</p>
        </div>
        <button type="button" onClick={() => act.run('update', { action: 'publish', id: behind.id }, `The web page is up to date.${isPublic ? ' Readers may see it a minute or two from now.' : ''}`)} disabled={act.busy} className="rounded-lg bg-white px-6 py-3 text-base font-semibold text-accent hover:opacity-90 disabled:opacity-60">
          {act.busy ? 'Updating\u2026' : 'Update the web page'}
        </button>
      </div>
      <Note note={act.note} at="update" />
    </div>
  )
}
