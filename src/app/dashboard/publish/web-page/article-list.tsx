'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IssueRow } from '@/lib/issues'
import type { SeriesOption } from '@/lib/series'
import { SeriesTag } from '../../components/series-tile'
import { DANGER, DELETE, PRIMARY, SECONDARY } from '../act'
import { Ask } from '../ask'
import { Note } from '../note'
import { post, useAct } from '../use-act'
import { day } from '../when'

const API = '/api/settings/articles'
const LINK = 'text-accent hover:text-ink'
/** The rest is a click away, so a long list doesn't push anything off the screen */
const SHOWN = 10
const ALL = 'all'

export interface ListRow extends Omit<IssueRow, 'deleted'> {
  hidden?: boolean
  /** Its email, once that went out or is scheduled */
  email: { state: 'scheduled' | 'sent'; at: string | null } | null
  /** It is the one the next newsletter leads with */
  leads: boolean
  /** Distill wrote it in the latest round, to choose from */
  fresh: boolean
}

const nameOf = (r: ListRow) => r.headline || 'Not written yet'

/** Every article, by whether readers can see it. writing: what Distill is writing about at this moment. */
export function ArticleList({ rows, series, writing, address }: { rows: ListRow[]; series: SeriesOption[]; writing: string | null; address: string | null }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  /** The one it is asking about, or all */
  const [asking, setAsking] = useState<string | null>(null)
  const catchUp = () => {
    setAsking(null)
    startRefresh(() => router.refresh())
  }

  /** Only those that were on the screen. One that can't be deleted doesn't hold up the rest. */
  async function remove(chosen: ListRow[]) {
    const kept: string[] = []
    for (const r of chosen) {
      try {
        await post(API, { action: 'delete', id: r.id })
      } catch (e) {
        kept.push(`\u201c${nameOf(r)}\u201d wasn't deleted. ${e instanceof Error ? e.message : ''}`)
      }
    }
    if (kept.length === 0) return
    catchUp()
    throw new Error(kept.join(' '))
  }
  const act = useAct((body) => remove((body as { rows: ListRow[] }).rows), catchUp, refreshing)
  const { busy } = act

  const published = rows.filter((r) => r.state !== 'off')
  const drafts = rows.filter((r) => r.state === 'off' && r.article)
  const fresh = drafts.filter((r) => r.fresh && !r.email)
  const older = drafts.filter((r) => !fresh.includes(r))
  const surveys = rows.filter((r) => r.state === 'off' && !r.article)
  const canDelete = (r: ListRow) => r.article && r.state === 'off' && !r.email
  const ask = (id: string) => setAsking(asking === id ? null : id)

  const question = (chosen: ListRow[], text: string, yes: string) => (
    <Ask question={text}>
      <button type="button" onClick={() => act.run('list', { rows: chosen }, chosen.length > 1 ? 'Deleted.' : `\u201c${nameOf(chosen[0])}\u201d is deleted.`)} disabled={busy} className={DANGER}>{busy ? 'Deleting\u2026' : yes}</button>
      <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
    </Ask>
  )

  const about = (r: ListRow) => [
    r.state === 'live' ? `Published ${day(r.date)}` : r.state === 'scheduled' ? `Publishes with its email on ${day(r.date)}` : `Written ${day(r.date)}`,
    r.email?.state === 'sent' ? `Emailed${r.email.at ? ` ${day(r.email.at)}` : ''}` : r.email && r.state !== 'scheduled' ? 'Email scheduled' : r.leads ? 'Leads the next newsletter' : '',
  ].filter(Boolean).join('. ')

  const item = (r: ListRow) => (
    <li key={r.id} className="px-4 py-3 text-sm sm:px-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          {r.series && <span className="mb-1.5 block"><SeriesTag series={series.find((s) => s.id === r.series)} /></span>}
          <Link href={`/dashboard/publish/web-page/${r.id}`} className="block font-medium text-ink hover:text-accent">{nameOf(r)}</Link>
          <p className="text-dim">{about(r)}</p>
        </div>
        {r.state === 'live' && address && <a href={`${address}/${r.slug}`} target="_blank" rel="noreferrer" aria-label={`See ${nameOf(r)} on your web page`} className={`${SECONDARY} shrink-0`}>See it live</a>}
        {canDelete(r) && <button type="button" aria-label={`Delete ${nameOf(r)}`} aria-expanded={asking === r.id} disabled={busy} onClick={() => ask(r.id)} className={`${DELETE} px-3 py-1.5`}>Delete</button>}
      </div>
      {asking === r.id && <div className="mt-3">{question([r], `Delete \u201c${nameOf(r)}\u201d, with its words and your take? You can't undo it.`, 'Delete it')}</div>}
    </li>
  )

  const list = (all: ListRow[]) => (
    <div className="rounded-xl border border-edge bg-panel">
      <ul className="divide-y divide-edge">{all.slice(0, SHOWN).map(item)}</ul>
      {all.length > SHOWN && (
        <details className="border-t border-edge">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink sm:px-5">Older ({all.length - SHOWN})</summary>
          <ul className="divide-y divide-edge border-t border-edge">{all.slice(SHOWN).map(item)}</ul>
        </details>
      )}
    </div>
  )

  const deletable = older.filter(canDelete)
  return (
    <div className="max-w-3xl space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">Articles</h3>
          <Link href="/dashboard/publish/web-page/new" className={PRIMARY}>New article</Link>
        </div>
        <p className="text-sm text-dim">Write one and publish it whenever you like. To email it as well, have it lead a <Link href="/dashboard/publish/newsletter" className={LINK}>newsletter</Link>.{!address && <> Your web page isn&apos;t public yet. <Link href="/dashboard/publish/web-page/setup" className={LINK}>Make it public in Page setup</Link></>}</p>
        {writing && <p role="status" className="rounded-lg bg-panel-alt px-3 py-2 text-sm text-ink">Distill is writing about &ldquo;{writing}&rdquo;. It shows here once it is ready.</p>}
        <Note note={act.note} at="list" />
      </div>

      {fresh.length > 0 && (
        <section aria-labelledby="fresh-title" className="space-y-3">
          <div>
            <h4 id="fresh-title" className="text-sm font-medium text-ink">New from Distill</h4>
            <p className="text-sm text-dim">Each is a whole article on its own theme. Publish the ones you like, and the others keep for later.</p>
          </div>
          {list(fresh)}
        </section>
      )}

      <section aria-labelledby="drafts-title" className="space-y-3">
        <div className="flex min-h-8 items-center justify-between gap-4 pr-4 sm:pr-5">
          <h4 id="drafts-title" className="text-sm font-medium text-ink">Drafts</h4>
          {deletable.length > 1 && <button type="button" aria-expanded={asking === ALL} disabled={busy} onClick={() => ask(ALL)} className={`${DELETE} px-3 py-1.5`}>Delete all</button>}
        </div>
        {asking === ALL && question(deletable, `Delete all ${deletable.length} drafts, with their words and your takes? You can't undo it.`, `Delete ${deletable.length} drafts`)}
        {older.length > 0 ? list(older) : <p className="rounded-xl border border-edge bg-panel p-5 text-sm text-dim">{fresh.length > 0 ? 'No other drafts.' : 'No drafts yet.'}</p>}
      </section>

      <section aria-labelledby="published-title" className="space-y-3">
        <h4 id="published-title" className="text-sm font-medium text-ink">Published</h4>
        {published.length > 0 ? list(published) : <p className="rounded-xl border border-edge bg-panel p-5 text-sm text-dim">Nothing is published yet.</p>}
      </section>

      {surveys.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-ink">Surveys of the news, not published ({surveys.length})</summary>
          <div className="mt-3">{list(surveys)}</div>
        </details>
      )}
    </div>
  )
}
