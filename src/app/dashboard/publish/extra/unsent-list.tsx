'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ExtraRow } from '@/lib/extra-issues'
import { DANGER, DELETE, SECONDARY } from '../act'
import { Ask } from '../ask'
import { Note } from '../note'
import { post, useAct } from '../use-act'
import { EXTRA_API } from './start-panel'

const ALL = 'all'

/** The special issues still to go out. Drafts can be deleted here; a scheduled one has to be stopped first. */
export function UnsentList({ extras }: { extras: ExtraRow[] }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  /** The one it is asking about, or all */
  const [asking, setAsking] = useState<string | null>(null)
  const drafts = extras.filter((e) => e.state === 'draft')
  const catchUp = () => {
    setAsking(null)
    startRefresh(() => router.refresh())
  }

  /** Only those that were on the screen. One that can't be deleted doesn't hold up the rest. */
  async function remove(rows: ExtraRow[]) {
    const kept: string[] = []
    for (const { id, label } of rows) {
      try {
        await post(EXTRA_API, { action: 'delete', id })
      } catch (e) {
        kept.push(`\u201c${label}\u201d wasn't deleted. ${e instanceof Error ? e.message : ''}`)
      }
    }
    if (kept.length === 0) return
    catchUp()
    throw new Error(kept.join(' '))
  }

  const act = useAct((body) => remove((body as { rows: ExtraRow[] }).rows), catchUp, refreshing)
  const { busy } = act
  const ask = (id: string) => setAsking(asking === id ? null : id)
  const question = (rows: ExtraRow[], text: string, yes: string) => (
    <Ask question={text}>
      <button type="button" onClick={() => act.run('list', { rows }, rows.length > 1 ? 'Deleted.' : `\u201c${rows[0].label}\u201d is deleted.`)} disabled={busy} className={DANGER}>{busy ? 'Deleting\u2026' : yes}</button>
      <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
    </Ask>
  )

  if (extras.length === 0) return <Note note={act.note} at="list" />
  return (
    <section aria-labelledby="yours-title" className="max-w-3xl space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-4 pr-5">
        <h4 id="yours-title" className="text-sm font-medium text-ink">{drafts.length < extras.length ? 'Drafts and scheduled' : 'Drafts'}</h4>
        {drafts.length > 1 && <button type="button" aria-expanded={asking === ALL} disabled={busy} onClick={() => ask(ALL)} className={`${DELETE} px-3 py-1.5`}>{drafts.length < extras.length ? 'Delete all drafts' : 'Delete all'}</button>}
      </div>
      {asking === ALL && question(drafts, `Delete all ${drafts.length} drafts, with their words and your takes? You can't undo it.`, `Delete ${drafts.length} drafts`)}
      <Note note={act.note} at="list" />
      <ul className="divide-y divide-edge rounded-xl border border-edge bg-panel">
        {extras.map((e) => (
          <li key={e.id} className="text-sm">
            <div className="flex items-center justify-between gap-4 px-5 py-3">
              <Link href={`/dashboard/publish/extra/${e.id}`} className="group min-w-0 flex-1">
                <span className="block truncate font-medium text-ink group-hover:text-accent">{e.label}</span>
                <span className="block truncate text-dim">{e.headline || 'Not written yet'}</span>
              </Link>
              {e.state === 'scheduled' ? (
                <span className="shrink-0 text-dim">Scheduled</span>
              ) : (
                <button type="button" aria-label={`Delete ${e.label}`} aria-expanded={asking === e.id} disabled={busy} onClick={() => ask(e.id)} className={`${DELETE} px-3 py-1.5`}>Delete</button>
              )}
            </div>
            {asking === e.id && <div className="px-5 pb-4">{question([e], `Delete \u201c${e.label}\u201d, with its words and your take? You can't undo it.`, 'Delete it')}</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}
