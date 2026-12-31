'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { KeptRow } from '@/lib/kept-issues'
import type { SeriesOption } from '@/lib/series'
import { TOPIC_MAX } from '@/lib/topic-issue'
import { DANGER, DELETE, FIELD, PRIMARY, SECONDARY, type Act } from './act'
import { Ask } from './ask'
import { Note } from './note'
import { SeriesTag } from '../components/series-tile'
import { SeriesChoice } from './series-choice'
import { WRITING } from './start-parts'
import { post } from './use-act'

const API = '/api/settings/newsletter'

export interface Picked {
  headline: string
  topic: string
  series?: string
  points: number
  /** Where it is now, such as "In the draft" */
  place: string
}

/** The theme on a line of its own, since it often ends in a question mark */
const About = ({ topic, headline, points, more = '' }: Pick<KeptRow, 'topic' | 'headline' | 'points'> & { more?: string }) => (
  <>
    {topic !== headline && <span className="block text-dim">{topic}</span>}
    <span className="block text-dim" suppressHydrationWarning>{[points > 1 ? `${points} points` : '', more].filter(Boolean).join(', ')}</span>
  </>
)

/** Whole issues to choose from. One is picked, and the others stay until someone uses or deletes them. another: the series to write one more in, unless someone picks. held: why none can be swapped in now. */
export function ChoicesPanel({ picked, kept, series, another, held, act }: { picked: Picked | null; kept: KeptRow[]; series: SeriesOption[]; another: string | null; held: string | null; act: Act }) {
  const { busy, doing } = act
  const [topic, setTopic] = useState('')
  /** Undefined until someone picks one */
  const [chosen, setChosen] = useState<string | null>()
  const inSeries = chosen === undefined ? another : chosen
  const tag = (id: string | undefined) => id && <span className="mb-1.5 block"><SeriesTag series={series.find((s) => s.id === id)} /></span>
  /** The one it is asking about */
  const [asking, setAsking] = useState<string | null>(null)
  const writing = busy && doing === 'choice'
  const fresh = kept.filter((k) => !k.earlier)
  const earlier = kept.filter((k) => k.earlier)

  async function write() {
    const typed = topic.trim()
    // Two requests, since thinking of a theme takes a while too
    const body = async () => {
      if (typed) return { action: 'write-choice', topic: typed, series: inSeries }
      const idea = await post(API, { action: 'another-topic', series: inSeries })
      return { action: 'write-choice', topic: idea.topic, articles: idea.market, series: inSeries === null ? null : idea.series ?? inSeries }
    }
    if (await act.run('choice', body, 'Written. It waits here until you use it.')) {
      setTopic('')
      setChosen(undefined)
    }
  }

  const row = (k: KeptRow) => (
    <li key={k.id} className="px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <span className="min-w-0 max-w-2xl">
          {tag(k.series)}
          <span className="block font-medium text-ink">{k.headline}</span>
          <About {...k} more={`written ${new Date(k.writtenAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`} />
        </span>
        <span className="flex shrink-0 flex-wrap gap-2">
          <Link href={`/dashboard/publish/kept/${k.id}`} aria-label={`Read ${k.headline}`} className={SECONDARY}>Read</Link>
          <button type="button" disabled={busy || held !== null} onClick={() => act.run(k.id, { action: 'use-choice', id: k.id }, 'Swapped.', 'choices')} aria-label={`Use ${k.headline}`} className={SECONDARY}>{busy && doing === k.id ? 'Swapping\u2026' : 'Use this one'}</button>
          <button type="button" disabled={busy} aria-expanded={asking === k.id} aria-label={`Delete ${k.headline}`} onClick={() => setAsking(asking === k.id ? null : k.id)} className={`${DELETE} px-4 py-2`}>Delete</button>
        </span>
      </div>
      {asking === k.id && (
        <div className="mt-3 max-w-2xl">
          <Ask question="Delete this issue, with its words and any take? You can't undo it.">
            <button
              type="button"
              disabled={busy}
              className={DANGER}
              onClick={async () => {
                if (await act.run('choices', { action: 'delete-choice', id: k.id }, 'Deleted.')) setAsking(null)
              }}
            >
              Delete it
            </button>
            <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
          </Ask>
        </div>
      )}
      <div className="empty:hidden [&>*]:mt-2"><Note note={act.note} at={k.id} /></div>
    </li>
  )

  return (
    <section aria-labelledby="choices-title" className="rounded-xl border border-edge bg-panel text-sm">
      <div className="max-w-3xl space-y-1 px-4 pt-4 sm:px-5">
        <h4 id="choices-title" className="font-medium text-ink">Issues to choose from</h4>
        <p className="text-dim">Each is a whole issue on its own theme. Swap one in and the other waits here, with its words, pictures and take.</p>
      </div>

      {(picked || fresh.length > 0) && (
        <ul className="mt-3 divide-y divide-edge-dim border-t border-edge-dim">
          {picked && (
            <li className="flex flex-col gap-2 bg-accent-wash px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
              <span className="min-w-0 max-w-2xl">
                {tag(picked.series)}
                <span className="block font-medium text-ink">{picked.headline}</span>
                <About {...picked} />
              </span>
              <span className="shrink-0 font-medium text-accent">{picked.place}</span>
            </li>
          )}
          {fresh.map(row)}
        </ul>
      )}

      {earlier.length > 0 && (
        <details className="mt-3 border-t border-edge-dim [ul+&]:mt-0">
          <summary className="cursor-pointer px-4 py-3 font-medium text-ink sm:px-5">From earlier rounds ({earlier.length})</summary>
          <ul className="divide-y divide-edge-dim border-t border-edge-dim">{earlier.map(row)}</ul>
        </details>
      )}

      <div className="space-y-3 border-t border-edge-dim px-4 py-4 sm:px-5 [&:first-of-type]:mt-3">
        {held && kept.length > 0 && <p className="text-ink">{held}</p>}
        <Note note={act.note} at="choices" />
        <form
          className="max-w-3xl space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            write()
          }}
        >
          <SeriesChoice id="choice-series" label="Series of the next one" series={series} value={inSeries} busy={busy} onChange={setChosen} />
          <div>
            <label htmlFor="choice-topic" className="block font-medium text-ink">Write another</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="choice-topic" aria-describedby="choice-help" value={topic} minLength={3} maxLength={TOPIC_MAX} disabled={busy} placeholder="A theme, or leave it empty" onChange={(e) => setTopic(e.target.value)} className={`${FIELD} min-w-0 flex-1`} />
              <button disabled={busy} className={`${kept.length > 0 ? SECONDARY : PRIMARY} shrink-0`}>{writing ? 'Writing\u2026' : 'Write another issue'}</button>
            </div>
            <p id="choice-help" className="mt-1.5 text-dim">Without a theme, Distill picks one that none of these has.</p>
          </div>
        </form>
        {writing && WRITING}
        <Note note={act.note} at="choice" />
      </div>
    </section>
  )
}
