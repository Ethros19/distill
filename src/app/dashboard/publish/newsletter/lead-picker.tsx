'use client'

import Link from 'next/link'
import type { SeriesOption } from '@/lib/series'
import { SeriesTag } from '../../components/series-tile'
import { SECONDARY, type Act } from '../act'
import { Note } from '../note'
import { day } from '../when'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'
/** The rest is a click away */
const SHOWN = 6

export interface Candidate {
  id: string
  headline: string
  series?: string
  /** When it was published, or null when it isn't */
  published: string | null
  written: string
  /** Its email went out or is scheduled, so it can't lead another */
  emailed: { state: 'scheduled' | 'sent'; at: string | null } | null
}

/** Any article can lead the newsletter, published or not. current: the one that does, which isn't offered. survey: offers this week's news in place of an article. held: why nothing can be chosen now. */
export function LeadPicker({ articles, current, series, survey, title, help, held, act }: { articles: Candidate[]; current: string | null; series: SeriesOption[]; survey: boolean; title: string; help: string; held?: string | null; act: Act }) {
  const { busy, doing, note } = act
  const free = articles.filter((a) => !a.emailed && a.id !== current)
  const gone = articles.filter((a) => a.emailed && a.id !== current)
  const about = (a: Candidate) => (a.published ? `Published ${day(a.published)}` : `Draft, written ${day(a.written)}`)

  const row = (a: Candidate) => (
    <li key={a.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5 sm:px-5">
      <div className="min-w-0">
        {a.series && <span className="mb-1.5 block"><SeriesTag series={series.find((s) => s.id === a.series)} /></span>}
        <Link href={`/dashboard/publish/web-page/${a.id}`} className="block font-medium text-ink hover:text-accent">{a.headline}</Link>
        <p className="text-dim">{about(a)}{a.emailed && (a.emailed.state === 'scheduled' ? '. Email scheduled' : `. Emailed${a.emailed.at ? ` ${day(a.emailed.at)}` : ''}`)}</p>
      </div>
      {!a.emailed && <button type="button" disabled={busy || Boolean(held)} aria-label={`Use ${a.headline}`} onClick={() => act.run(`lead:${a.id}`, { action: 'lead', id: a.id }, 'It leads the next newsletter.', 'lead')} className={`${SECONDARY} shrink-0 self-start sm:self-auto`}>{busy && doing === `lead:${a.id}` ? 'Loading\u2026' : 'Use this one'}</button>}
    </li>
  )
  const list = (rows: Candidate[]) => <ul className="divide-y divide-edge">{rows.map(row)}</ul>
  const more = (name: string, rows: Candidate[]) => rows.length > 0 && (
    <details className="border-t border-edge">
      <summary className="cursor-pointer px-4 py-3 font-medium text-ink sm:px-5">{name} ({rows.length})</summary>
      <div className="border-t border-edge">{list(rows)}</div>
    </details>
  )

  return (
    <section aria-labelledby="lead-title" className="rounded-xl border border-edge bg-panel text-sm">
      <div className="space-y-2 border-b border-edge px-4 py-4 sm:px-5">
        <h4 id="lead-title" className="font-medium text-ink">{title}</h4>
        <p className="text-dim">{help}</p>
        {held && <p className="text-ink">{held}</p>}
        <Note note={note} at="lead" />
        {note?.bad && note.at.startsWith('lead:') && <Note note={note} at={note.at} />}
      </div>
      {free.length > 0 ? list(free.slice(0, SHOWN)) : <p className="px-4 py-4 text-dim sm:px-5">{articles.length > 0 ? 'There is no other article to use.' : 'There are no articles yet.'}</p>}
      {more('Older', free.slice(SHOWN))}
      {more('Already emailed', gone)}
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-edge px-4 py-3 sm:px-5">
        <Link href="/dashboard/publish/web-page/new" className={LINK}>Write a new article</Link>
        {survey && <button type="button" disabled={busy || Boolean(held)} onClick={() => act.run('survey', { action: 'survey' }, 'The next newsletter is a survey of the news.', 'lead')} className={LINK}>{busy && doing === 'survey' ? 'Making it\u2026' : 'Send a survey of the news instead'}</button>}
      </div>
      <div className="empty:hidden [&>*]:mx-4 [&>*]:mb-4">{note?.bad && <Note note={note} at="survey" />}</div>
    </section>
  )
}
