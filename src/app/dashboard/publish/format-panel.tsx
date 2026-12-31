'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { Week } from '@/lib/newsletter'
import type { SeriesOption } from '@/lib/series'
import type { Format } from '@/lib/topic-issue'
import { PRIMARY, SECONDARY, type Act } from './act'
import { LoadIssue } from './load-issue'
import { SeriesTag } from '../components/series-tile'
import { Note } from './note'
import { SeriesChoice } from './series-choice'
import { Ideas, Options, TopicBox, TwoColumns, WRITING } from './start-parts'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

const FORMATS: { value: Format; title: string; text: string }[] = [
  { value: 'topic', title: 'Single topic', text: 'One theme or story in depth, with your take on it.' },
  { value: 'survey', title: 'Survey of the news', text: 'Several stories in short.' },
]

/** What this issue is: its format and, for one story, which one. due: the series whose turn it is. */
export function FormatPanel({ week, series, due, act }: { week: Week; series: SeriesOption[]; due: string | null; act: Act }) {
  const { busy, doing } = act
  const { issue, topics, format } = week
  /** Choosing again when there is an issue already */
  const [choosing, setChoosing] = useState(false)
  const [topic, setTopic] = useState('')
  /** Undefined until someone picks one */
  const [picked, setPicked] = useState<string | null>()
  const inSeries = picked === undefined ? issue?.series ?? due : picked
  const open = format === 'topic' && (!issue || choosing)
  const writing = busy && doing === 'write'

  async function write() {
    // One that was changed is no longer about the articles it came from
    const articles = topics.find((t) => t.topic === topic)?.market ?? []
    if (await act.run('write', { action: 'write', topic: topic.trim(), articles, series: inSeries }, 'Written. Read it, then add your take.')) {
      setChoosing(false)
      setTopic('')
      setPicked(undefined)
    }
  }

  const formats = (
    <div className="space-y-3">
      <h4 id="format-title" className="text-sm font-medium text-ink">Format of this issue</h4>
      <Options name="format" labelledBy="format-title" options={FORMATS} value={format} busy={busy} across={!open} onChange={(to) => act.run('format', { action: 'format', format: to }, 'Changed.')} />
      {/* The choice itself shows that it worked */}
      {act.note?.bad && <Note note={act.note} at="format" />}
    </div>
  )
  const foot = (
    <div className="space-y-2 text-sm text-dim">
      <LoadIssue act={act} replaces={issue !== null} label="Load an issue from a file" />
      <Note note={act.note} at="load" />
      <p>Each issue starts as set in <Link href="/dashboard/settings/email" className={LINK}>Email settings</Link>.</p>
    </div>
  )

  if (open) {
    return (
      <section aria-label="Start this issue" className="overflow-hidden rounded-xl border border-edge bg-panel">
        <TwoColumns left={<>{formats}{foot}</>}>
          <SeriesChoice id="write-series" series={series} value={inSeries} busy={busy} onChange={setPicked} />
          <TopicBox topic={topic} setTopic={setTopic} busy={busy} button={writing ? 'Writing\u2026' : issue ? 'Write this one instead' : 'Write this issue'} write={write} />
          {issue && (
            <div className="space-y-3">
              <p className="text-sm text-ink">This replaces the issue about &ldquo;{issue.topic}&rdquo;, with any changes you made to it. Your take, your own moment and your sign-off stay.</p>
              <button type="button" onClick={() => setChoosing(false)} disabled={busy} className={SECONDARY}>Cancel</button>
            </div>
          )}
          {writing && WRITING}
          <Note note={act.note} at="write" />
          <Ideas
            title={topics.length > 0 ? 'Or pick an idea' : 'Need an idea?'}
            help={topics.length > 0 ? 'From what Distill read lately.' : 'Distill can suggest some from what it read lately.'}
            action={<button type="button" onClick={() => act.run('topics', { action: 'topics' }, 'Here are some ideas.')} disabled={busy} className={SECONDARY}>{busy && doing === 'topics' ? 'Looking\u2026' : topics.length > 0 ? 'Suggest others' : 'Suggest topics'}</button>}
            ideas={topics.map((t) => ({
              key: t.topic,
              topic: t.topic,
              tag: t.series && <SeriesTag series={series.find((s) => s.id === t.series)} />,
              why: t.why,
              more: t.articles.length > 0 && <>From {t.articles.map((a, n) => <span key={a.url}>{n > 0 && ', '}<a href={a.url} target="_blank" rel="noreferrer" title={a.title} className={LINK}>{a.label}</a></span>)}</>,
            }))}
            topic={topic}
            pick={(topic) => {
              setTopic(topic)
              setPicked(topics.find((t) => t.topic === topic)?.series ?? null)
            }}
            busy={busy}
          >
            {act.note?.bad && <div className="mt-3"><Note note={act.note} at="topics" /></div>}
          </Ideas>
        </TwoColumns>
      </section>
    )
  }

  return (
    <section aria-labelledby="format-title" className="rounded-xl border border-edge bg-panel">
      <div className="p-5">{formats}</div>

      {format === 'topic' && issue && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-edge px-5 py-4 text-sm">
          <p className="min-w-0 text-dim">
            Topic: <span className="font-medium text-ink">{issue.topic}</span>
          </p>
          <span className="flex flex-wrap gap-x-5">
            {issue.by === 'distill' && (
              <button
                type="button"
                onClick={() => {
                  setTopic(issue.topic)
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

      <div className="px-5 empty:hidden [&>*]:mb-5"><Note note={act.note} at="write" /></div>
      <div className="border-t border-edge px-5 py-4">{foot}</div>
    </section>
  )
}

/** Between issues: what the next one starts with. on: the day it does. */
export function NextIssue({ headline, on, act }: { headline: string | null; on: string; act: Act }) {
  return (
    <section aria-labelledby="next-title" className="space-y-3 rounded-xl border border-edge bg-panel p-5 text-sm">
      <h4 id="next-title" className="font-medium text-ink">Next issue</h4>
      {headline ? (
        <>
          <p className="text-ink">&ldquo;{headline}&rdquo; is ready. On {on}, the synthesis puts it in a draft for you to approve. You can read and change it now.</p>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-3">
            <Link href="/dashboard/publish/next" className={PRIMARY}>Read and edit</Link>
            <LoadIssue act={act} replaces label="Load another in its place" />
            <button type="button" disabled={act.busy} onClick={() => act.run('load', { action: 'drop-next' }, 'Taken out. The next issue starts without it.')} className="text-dim hover:text-sig-high disabled:opacity-50">Take it out</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-dim">It starts on {on}. If you already have one written, load it now and it will be waiting for you.</p>
          <LoadIssue act={act} label="Load an issue from a file" />
        </>
      )}
      <Note note={act.note} at="load" />
    </section>
  )
}
