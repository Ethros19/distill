'use client'

import type { ReactNode } from 'react'
import { TOPIC_MAX } from '@/lib/topic-issue'
import { FIELD, PRIMARY } from './act'

/** Shared by the two places an issue starts: the weekly one and a special one */

export const WRITING = <p role="status" className="text-sm text-dim">Distill is reading the full articles and writing. This can take a few minutes, so keep this page open.</p>

/** What kind of issue on the left, and what goes in it on the right */
export function TwoColumns({ left, children }: { left: ReactNode; children: ReactNode }) {
  return (
    <div className="grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="space-y-5 border-b border-edge p-5 lg:border-b-0 lg:border-r">{left}</div>
      <div className="min-w-0 p-5 lg:px-7"><div className="max-w-[52rem] space-y-5">{children}</div></div>
    </div>
  )
}

/** One choice out of a few, in one box. across: side by side where there is room. */
export function Options<T extends string>({ name, labelledBy, options, value, busy, across = false, onChange }: { name: string; labelledBy: string; options: { value: T; title: string; text: string }[]; value: T; busy: boolean; across?: boolean; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={`overflow-hidden rounded-lg border border-edge ${across ? 'grid divide-y divide-edge sm:grid-cols-2 sm:divide-x sm:divide-y-0' : 'divide-y divide-edge'}`}>
      {options.map((o) => (
        <label key={o.value} className={`flex items-start gap-3 px-4 py-3 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent ${value === o.value ? 'bg-accent-wash' : busy ? '' : 'hover:bg-panel-alt'} ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
          <input type="radio" name={name} checked={value === o.value} disabled={busy} onChange={() => onChange(o.value)} className="mt-1 shrink-0 outline-none accent-[var(--accent)]" />
          <span className="min-w-0 text-sm">
            <span className="block font-medium text-ink">{o.title}</span>
            <span className="block text-dim">{o.text}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

/** What the issue will be about, with the button that writes it. Whatever is in the box is what gets written. */
export function TopicBox({ topic, setTopic, busy, ready = true, button, write }: { topic: string; setTopic: (topic: string) => void; busy: boolean; ready?: boolean; button: string; write: () => void }) {
  return (
    <form
      id="topic-box"
      className="scroll-mt-28"
      onSubmit={(e) => {
        e.preventDefault()
        write()
      }}
    >
      <label htmlFor="topic" className="block text-sm font-medium text-ink">What is it about?</label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input id="topic" aria-describedby="topic-help" value={topic} maxLength={TOPIC_MAX} disabled={busy} placeholder="Such as: why are hotel rates up?" onChange={(e) => setTopic(e.target.value)} className={`${FIELD} min-w-0 flex-1`} />
        <button disabled={busy || !ready || topic.trim().length < 3} className={`${PRIMARY} shrink-0`}>{button}</button>
      </div>
      <p id="topic-help" className="mt-1.5 text-sm text-dim">Distill needs to have read an article about it in the last 45 days.</p>
    </form>
  )
}

export interface Idea {
  key: string
  topic: string
  /** What kind it is, over the topic */
  tag?: ReactNode
  /** Why it is here */
  why: string
  more?: ReactNode
}

/** Ideas for the box above. Picking one puts it there, where it can still be changed. */
export function Ideas({ title, help, action, ideas, topic, pick, busy, children }: { title: string; help?: string; action?: ReactNode; ideas: Idea[]; topic: string; pick: (topic: string) => void; busy: boolean; children?: ReactNode }) {
  return (
    <section aria-labelledby="ideas-title">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h5 id="ideas-title" className="text-sm font-medium text-ink">{title}</h5>
        {action}
      </div>
      {help && <p className="mt-0.5 text-sm text-dim">{help}</p>}
      {ideas.length > 0 && (
        <ul className="mt-3 divide-y divide-edge-dim border-y border-edge-dim">
          {ideas.map((idea) => {
            const picked = topic === idea.topic
            return (
              <li key={idea.key} className={picked ? 'bg-accent-wash' : ''}>
                <button
                  type="button"
                  aria-pressed={picked}
                  disabled={busy}
                  onClick={() => {
                    pick(idea.topic)
                    // On a phone the box can be off the screen
                    document.getElementById('topic-box')?.scrollIntoView({ block: 'nearest' })
                  }}
                  className={`group block w-full px-3 pt-2.5 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${idea.more ? 'pb-0.5' : 'pb-2.5'} ${busy ? 'opacity-60' : ''}`}
                >
                  {idea.tag && <span className="mb-1 block">{idea.tag}</span>}
                  <span className={`block font-medium ${picked ? 'text-accent' : 'text-ink group-enabled:group-hover:text-accent'}`}>{idea.topic}</span>
                  <span title={idea.why} className="mt-0.5 line-clamp-2 text-dim">{idea.why}</span>
                </button>
                {idea.more && <p className="px-3 pb-2.5 text-sm text-muted">{idea.more}</p>}
              </li>
            )
          })}
        </ul>
      )}
      {children}
    </section>
  )
}
