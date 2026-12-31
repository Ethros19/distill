'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { KeptRow } from '@/lib/kept-issues'
import { TOPIC_MAX } from '@/lib/topic-issue'
import { DANGER, DELETE, FIELD, PRIMARY, SECONDARY, type Act } from './act'
import { Ask } from './ask'
import { Note } from './note'
import { WRITING } from './start-parts'
import { post } from './use-act'

const API = '/api/settings/newsletter'

export interface Picked {
  headline: string
  topic: string
  points: number
  /** Where it is now, such as "In the draft" */
  place: string
}

const about = ({ topic, headline, points }: Pick<KeptRow, 'topic' | 'headline' | 'points'>) =>
  [topic === headline ? '' : topic, points > 1 ? `${points} points` : ''].filter(Boolean).join(', ')

/** Whole issues to choose from. One is picked, and the others stay until someone uses or deletes them. held: why none can be swapped in now. */
export function ChoicesPanel({ picked, kept, held, act }: { picked: Picked | null; kept: KeptRow[]; held: string | null; act: Act }) {
  const { busy, doing } = act
  const [topic, setTopic] = useState('')
  /** The one it is asking about */
  const [asking, setAsking] = useState<string | null>(null)
  const writing = busy && doing === 'choice'

  async function write() {
    const typed = topic.trim()
    // Two requests, since thinking of a theme takes a while too
    const body = async () => {
      if (typed) return { action: 'write-choice', topic: typed }
      const idea = await post(API, { action: 'another-topic' })
      return { action: 'write-choice', topic: idea.topic, articles: idea.market }
    }
    if (await act.run('choice', body, 'Written. It waits here until you use it.')) setTopic('')
  }

  return (
    <section aria-labelledby="choices-title" className="rounded-xl border border-edge bg-panel text-sm">
      <div className="max-w-3xl space-y-1 px-4 pt-4 sm:px-5">
        <h4 id="choices-title" className="font-medium text-ink">Issues to choose from</h4>
        <p className="text-dim">Each is a whole issue on its own theme. Swap one in and the other waits here, with its words, pictures and take.</p>
      </div>

      {(picked || kept.length > 0) && (
        <ul className="mt-3 divide-y divide-edge-dim border-t border-edge-dim">
          {picked && (
            <li className="flex flex-col gap-2 bg-accent-wash px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
              <span className="min-w-0 max-w-2xl">
                <span className="block font-medium text-ink">{picked.headline}</span>
                <span className="block text-dim">{about(picked)}</span>
              </span>
              <span className="shrink-0 font-medium text-accent">{picked.place}</span>
            </li>
          )}
          {kept.map((k) => (
            <li key={k.id} className="px-4 py-3 sm:px-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <span className="min-w-0 max-w-2xl">
                  <span className="block font-medium text-ink">{k.headline}</span>
                  <span className="block text-dim" suppressHydrationWarning>{[about(k), `written ${new Date(k.writtenAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`].filter(Boolean).join(', ')}</span>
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
          ))}
        </ul>
      )}

      <div className="space-y-3 border-t border-edge-dim px-4 py-4 sm:px-5 [&:first-of-type]:mt-3">
        {held && kept.length > 0 && <p className="text-ink">{held}</p>}
        <Note note={act.note} at="choices" />
        <form
          className="max-w-3xl"
          onSubmit={(e) => {
            e.preventDefault()
            write()
          }}
        >
          <label htmlFor="choice-topic" className="block font-medium text-ink">Write another</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input id="choice-topic" aria-describedby="choice-help" value={topic} minLength={3} maxLength={TOPIC_MAX} disabled={busy} placeholder="A theme, or leave it empty" onChange={(e) => setTopic(e.target.value)} className={`${FIELD} min-w-0 flex-1`} />
            <button disabled={busy} className={`${kept.length > 0 ? SECONDARY : PRIMARY} shrink-0`}>{writing ? 'Writing\u2026' : 'Write another issue'}</button>
          </div>
          <p id="choice-help" className="mt-1.5 text-dim">Without a theme, Distill picks one that none of these has.</p>
        </form>
        {writing && WRITING}
        <Note note={act.note} at="choice" />
      </div>
    </section>
  )
}
