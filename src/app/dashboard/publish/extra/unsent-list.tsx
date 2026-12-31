'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ExtraRow } from '@/lib/extra-issues'
import { PRIMARY, SECONDARY } from '../act'
import { Ask } from '../ask'
import { Note } from '../note'
import { post, useAct } from '../use-act'
import { EXTRA_API } from './start-panel'

/** The special issues still to go out. A draft can be deleted here; a scheduled one has to be stopped first. */
export function UnsentList({ extras }: { extras: ExtraRow[] }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [asking, setAsking] = useState<string | null>(null)
  const act = useAct((body) => post(EXTRA_API, body), () => startRefresh(() => router.refresh()), refreshing)
  const { busy, doing } = act

  return (
    <ul className="divide-y divide-edge rounded-xl border border-edge bg-panel">
      {extras.map((e) => (
        <li key={e.id} className="text-sm">
          <div className="flex items-baseline justify-between gap-4 px-5 py-3">
            <Link href={`/dashboard/publish/extra/${e.id}`} className="group min-w-0 flex-1">
              <span className="block truncate font-medium text-ink group-hover:text-accent">{e.label}</span>
              {e.headline && <span className="block truncate text-dim">{e.headline}</span>}
            </Link>
            {e.state === 'scheduled' ? (
              <span className="shrink-0 text-dim">Scheduled</span>
            ) : (
              <button type="button" aria-label={`Delete ${e.label}`} aria-expanded={asking === e.id} disabled={busy} onClick={() => setAsking(asking === e.id ? null : e.id)} className="shrink-0 text-dim hover:text-sig-high disabled:opacity-50">Delete</button>
            )}
          </div>
          {asking === e.id && (
            <div className="space-y-3 px-5 pb-4">
              <Ask question={<>Delete &ldquo;{e.label}&rdquo;, with its words and your take? You can&apos;t undo it.</>}>
                <button type="button" onClick={() => act.run(e.id, { action: 'delete', id: e.id }, 'Deleted.')} disabled={busy} className={PRIMARY}>{busy && doing === e.id ? 'Deleting\u2026' : 'Delete it'}</button>
                <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
              </Ask>
              {act.note?.bad && <Note note={act.note} at={e.id} />}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
