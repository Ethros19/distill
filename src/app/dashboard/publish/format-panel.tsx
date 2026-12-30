'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { Week } from '@/lib/newsletter'
import { TOPIC_MAX, type Format } from '@/lib/topic-issue'
import { FIELD, PRIMARY, SECONDARY, type Act } from './act'
import { LoadIssue } from './load-issue'
import { Note } from './note'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

const CHOICES: { format: Format; title: string; text: string }[] = [
  { format: 'topic', title: 'Single topic', text: 'One real story, told in depth from the full articles, with your take on it.' },
  { format: 'survey', title: 'Survey of the week', text: 'Several stories in short, for a week with no one strong story.' },
]

/** What this issue is: its format and, for one story, which one */
export function FormatPanel({ week, act }: { week: Week; act: Act }) {
  const { busy, doing } = act
  const { issue, topics, format } = week
  /** Choosing again when there is an issue already */
  const [choosing, setChoosing] = useState(false)
  /** The place of a suggestion, or 'own' */
  const [picked, setPicked] = useState<number | 'own' | null>(null)
  const [own, setOwn] = useState('')
  const open = format === 'topic' && (!issue || choosing)
  const idea = typeof picked === 'number' ? topics[picked] : undefined
  const topic = idea?.topic ?? (picked === 'own' || topics.length === 0 ? own.trim() : '')
  const writing = busy && doing === 'write'

  async function write() {
    if (await act.run('write', { action: 'write', topic, articles: idea?.market ?? [] }, 'Written. Read it, then add your take.')) {
      setChoosing(false)
      setPicked(null)
    }
  }

  return (
    <section aria-labelledby="format-title" className="rounded-xl border border-edge bg-panel">
      <div className="space-y-3 p-5">
        <h4 id="format-title" className="text-sm font-medium text-ink">This week&apos;s format</h4>
        <div role="radiogroup" aria-labelledby="format-title" className="grid gap-3 sm:grid-cols-2">
          {CHOICES.map((c) => (
            <label key={c.format} className={`flex gap-3 rounded-lg border p-4 ${format === c.format ? 'border-accent bg-accent-wash' : 'border-edge hover:border-accent/40'} ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="radio" name="format" checked={format === c.format} disabled={busy} onChange={() => act.run('format', { action: 'format', format: c.format }, c.format === 'survey' ? 'This week is a survey.' : 'This week is a single topic.')} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                <span className="block text-sm font-medium text-ink">{c.title}</span>
                <span className="mt-0.5 block text-sm text-dim">{c.text}</span>
              </span>
            </label>
          ))}
        </div>
        <Note note={act.note} at="format" />
      </div>

      {format === 'topic' && issue && !choosing && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-edge px-5 py-4 text-sm">
          <p className="min-w-0 text-dim">
            Topic: <span className="font-medium text-ink">{issue.topic}</span>
          </p>
          <span className="flex flex-wrap gap-x-5">
            {issue.by === 'distill' && (
              <button
                type="button"
                onClick={() => {
                  setOwn(issue.topic)
                  setPicked('own')
                  setChoosing(true)
                }}
                disabled={busy}
                className={LINK}
              >
                Write it again
              </button>
            )}
            <button type="button" onClick={() => setChoosing(true)} disabled={busy} className={LINK}>Choose another topic</button>
          </span>
        </div>
      )}

      {open && (
        <div className="space-y-4 border-t border-edge p-5">
          <div>
            <h4 id="topic-title" className="text-sm font-medium text-ink">What is it about?</h4>
            <p className="mt-1 text-sm text-dim">{topics.length > 0 ? 'These come from what Distill read lately. Pick one, or type your own.' : 'Type a topic, or let Distill suggest some from what it read lately.'}</p>
          </div>
          <div role="radiogroup" aria-labelledby="topic-title" className="divide-y divide-edge-dim border-y border-edge-dim">
            {topics.map((t, i) => (
              <label key={t.topic} className={`flex gap-3 py-3 ${busy ? '' : 'cursor-pointer'}`}>
                <input type="radio" name="topic" checked={picked === i} disabled={busy} onChange={() => setPicked(i)} className="mt-1 accent-[var(--accent)]" />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-ink">{t.topic}</span>
                  <span className="mt-0.5 block text-sm text-dim">{t.why}</span>
                  {t.articles.length > 0 && (
                    <span className="mt-1 block text-sm text-muted">
                      From {t.articles.map((a, n) => <span key={a.url}>{n > 0 && ', '}<a href={a.url} target="_blank" rel="noreferrer" title={a.title} className={LINK}>{a.label}</a></span>)}
                    </span>
                  )}
                </span>
              </label>
            ))}
            <div className="flex gap-3 py-3">
              {topics.length > 0 && <input type="radio" name="topic" aria-label="A topic of your own" checked={picked === 'own'} disabled={busy} onChange={() => setPicked('own')} className="mt-3 accent-[var(--accent)]" />}
              <label className="min-w-0 flex-1 text-sm text-dim">
                <span className={topics.length > 0 ? 'sr-only' : 'mb-1 block'}>Your own topic</span>
                <input value={own} maxLength={TOPIC_MAX} disabled={busy} placeholder="Or type your own, such as: why are hotel rates up?" onFocus={() => setPicked('own')} onChange={(e) => { setPicked('own'); setOwn(e.target.value) }} className={`${FIELD} block w-full`} />
              </label>
            </div>
          </div>
          {issue && <p className="text-sm text-ink">This replaces the issue about &ldquo;{issue.topic}&rdquo;, with any changes you made to it. Your take, your own moment and your sign-off stay.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={write} disabled={busy || topic.length < 3} className={PRIMARY}>{writing ? 'Writing\u2026' : issue ? 'Write this one instead' : 'Write this issue'}</button>
            <button type="button" onClick={() => act.run('topics', { action: 'topics' }, 'Here are some ideas.')} disabled={busy} className={SECONDARY}>{busy && doing === 'topics' ? 'Looking\u2026' : topics.length > 0 ? 'Suggest others' : 'Suggest topics'}</button>
            {issue && <button type="button" onClick={() => setChoosing(false)} disabled={busy} className={SECONDARY}>Cancel</button>}
          </div>
          {writing && <p role="status" className="text-sm text-dim">Distill is reading the full articles and writing. This can take a few minutes, so keep this page open.</p>}
          <Note note={act.note} at="topics" />
        </div>
      )}
      <div className="px-5 empty:hidden [&>*]:mb-5"><Note note={act.note} at="write" /></div>

      <div className="space-y-2 border-t border-edge px-5 py-4 text-sm text-dim">
        <LoadIssue act={act} replaces={issue !== null} label="Have an issue that is already written? Load it from a file" />
        <Note note={act.note} at="load" />
        <p>Each week starts as set in <Link href="/dashboard/settings/email" className={LINK}>Email settings</Link>.</p>
      </div>
    </section>
  )
}

/** Between issues: what the next one starts with */
export function NextIssue({ headline, act }: { headline: string | null; act: Act }) {
  return (
    <section aria-labelledby="next-title" className="space-y-3 rounded-xl border border-edge bg-panel p-5 text-sm">
      <h4 id="next-title" className="font-medium text-ink">Next issue</h4>
      {headline ? (
        <>
          <p className="text-ink">&ldquo;{headline}&rdquo; is ready. Monday&apos;s synthesis puts it in a draft for you to read and approve.</p>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <LoadIssue act={act} replaces label="Load another in its place" />
            <button type="button" disabled={act.busy} onClick={() => act.run('load', { action: 'drop-next' }, 'Taken out. Monday starts without it.')} className="text-dim hover:text-sig-high disabled:opacity-50">Take it out</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-dim">Monday&apos;s synthesis starts it. If you already have one written, load it now and it will be waiting for you.</p>
          <LoadIssue act={act} label="Load an issue from a file" />
        </>
      )}
      <Note note={act.note} at="load" />
    </section>
  )
}
