'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { LABEL, LABEL_MAX } from '@/lib/extra-label'
import type { ReportChoice, StartChoices, StrongSignal } from '@/lib/signal-topics'
import { TOPIC_MAX } from '@/lib/topic-issue'
import { FIELD, PRIMARY, SECONDARY } from '../act'
import { LoadIssue } from '../load-issue'
import { Note } from '../note'
import { post, useAct } from '../use-act'

export const EXTRA_API = '/api/settings/newsletter/extra'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

type Way = 'topic' | 'trends' | 'file' | 'blank'
const WAYS: { way: Way; title: string; text: string }[] = [
  { way: 'topic', title: 'From a topic', text: 'Distill reads the full articles about it and writes the issue.' },
  { way: 'trends', title: 'From the trend report', text: 'Distill turns a quarter\'s Macro Trend Report into an issue.' },
  { way: 'file', title: 'From a file', text: 'You have an issue that was written somewhere else.' },
  { way: 'blank', title: 'A blank page', text: 'You write it yourself.' },
]

const WRITING = <p role="status" className="text-sm text-dim">Distill is reading the full articles and writing. This can take a few minutes, so keep this page open.</p>

const trendsTitle = (report: ReportChoice) => `${report.label} trends`

/** The ways to start an extra issue. extra: one that was made but not started, or that is started again when it has words already. */
export function StartPanel({ choices, extra, again = false, onDone }: { choices: StartChoices; extra?: { id: string; label: string }; again?: boolean; onDone?: () => void }) {
  const router = useRouter()
  const [moving, startMove] = useTransition()
  const [label, setLabel] = useState(extra?.label ?? LABEL)
  const [way, setWay] = useState<Way>('topic')
  const [topic, setTopic] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [quarter, setQuarter] = useState(choices.reports[0]?.quarter)
  const report = choices.reports.find((r) => r.quarter === quarter)
  const topicBox = useRef<HTMLInputElement>(null)
  /** Made once, however often starting it is tried */
  const made = useRef(extra)

  async function ready(): Promise<string> {
    const name = label.trim()
    if (!made.current) made.current = { id: String((await post(EXTRA_API, { action: 'start', label: name })).id), label: name }
    else if (made.current.label !== name) {
      await post(EXTRA_API, { action: 'label', id: made.current.id, label: name })
      made.current = { ...made.current, label: name }
    }
    return made.current.id
  }

  const act = useAct(
    async (body) => post(EXTRA_API, { ...body, id: await ready() }),
    () => {
      onDone?.()
      startMove(() => {
        if (!extra) router.push(`/dashboard/publish/extra/${made.current!.id}`)
        router.refresh()
      })
    },
    moving,
  )
  const wording = useAct(async (body) => setTopic(String((await post(EXTRA_API, body)).topic)), () => {}, false)
  const busy = act.busy || wording.busy
  const { doing } = act
  const nameless = !label.trim()

  /** A title that nobody has changed follows what the issue starts from */
  function choose(next: Way, from = report) {
    const untouched = [LABEL, ...choices.reports.map(trendsTitle)].includes(label)
    if (untouched && !again) setLabel(next === 'trends' && from ? trendsTitle(from) : LABEL)
    setWay(next)
  }

  async function pick(signal: StrongSignal) {
    const before = picked
    setPicked(signal.id)
    // The list is long, and the box that this fills is above it
    topicBox.current?.scrollIntoView({ block: 'center' })
    if (!(await wording.run('signal', { action: 'signal-topic', signal: signal.id }, 'Worded for readers from the signal you picked. Change it if you like.'))) setPicked(before)
  }

  return (
    <section aria-labelledby="start-title" className="max-w-3xl space-y-5 rounded-xl border border-edge bg-panel p-5">
      <h4 id="start-title" className="text-sm font-medium text-ink">{again ? 'Start it again' : 'Start an issue'}</h4>
      {!again && (
        <label className="block text-sm text-ink">
          Title of this issue
          <input value={label} maxLength={LABEL_MAX} disabled={busy} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
          <span className="mt-1 block text-sm text-dim">Readers see this in place of the newsletter&apos;s name: first in the subject line, and at the top of the email. For example, &ldquo;Q4 trends in event finance&rdquo;.</span>
        </label>
      )}
      <fieldset className="space-y-2">
        <legend className="text-sm text-ink">How to start</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {WAYS.filter((w) => !again || w.way !== 'blank').map((w) => (
            <label key={w.way} className={`flex items-start gap-3 rounded-lg border p-4 ${way === w.way ? 'border-accent bg-accent-wash' : 'border-edge hover:border-accent/40'} ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="radio" name="way" checked={way === w.way} disabled={busy} onChange={() => choose(w.way)} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                <span className="block text-sm font-medium text-ink">{w.title}</span>
                <span className="mt-0.5 block text-sm text-dim">{w.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {again && <p className="text-sm text-ink">This replaces the words you have now, with any changes you made to them. {way !== 'file' ? 'Your take, your own moment and your sign-off stay.' : 'Your take stays, unless the file has one.'}</p>}

      {way === 'topic' && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            act.run('write', { action: 'write', topic: topic.trim() }, 'Written. Read it, then add your take.')
          }}
        >
          <label className="block text-sm text-ink">
            What is it about?
            <input ref={topicBox} value={topic} maxLength={TOPIC_MAX} disabled={busy} placeholder="Such as: why are hotel rates up?" onChange={(e) => { setTopic(e.target.value); setPicked(null) }} className={`${FIELD} mt-1 block w-full`} />
            <span className="mt-1 block text-sm text-dim">Distill needs to have read an article about it in the last 45 days.</span>
          </label>
          {wording.busy && <p role="status" className="text-sm text-ink">Finding the question behind that signal{'\u2026'}</p>}
          <Note note={wording.note} at="signal" />
          {choices.signals.length > 0 && <Signals signals={choices.signals} picked={picked} pick={pick} busy={busy} />}
          <button disabled={busy || nameless || topic.trim().length < 3} className={PRIMARY}>{act.busy && doing === 'write' ? 'Writing\u2026' : 'Write this issue'}</button>
          {act.busy && doing === 'write' && WRITING}
        </form>
      )}
      {way === 'trends' && (report ? (
        <div className="space-y-3 text-sm">
          {choices.reports.length > 1 && (
            <label className="block text-ink">
              Quarter
              <select
                value={quarter}
                disabled={busy}
                onChange={(e) => {
                  setQuarter(e.target.value)
                  choose('trends', choices.reports.find((r) => r.quarter === e.target.value))
                }}
                className={`${FIELD} mt-1 block`}
              >
                {choices.reports.map((r) => <option key={r.quarter} value={r.quarter}>{r.label}</option>)}
              </select>
            </label>
          )}
          <div className="rounded-lg bg-panel-alt p-4">
            <p className="text-ink">The <Link href={`/dashboard/trends?quarter=${report.quarter}`} className={LINK}>{report.label} Macro Trend Report</Link> found:</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-dim">{report.trends.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
          {report.soFar && <p className="text-ink">This report covers {report.soFar.weeks} of the quarter&apos;s {report.soFar.of} weeks. The finished one is written after the quarter ends.</p>}
          <p className="text-dim">Distill reads the published articles behind the trends and writes a new piece for readers, with links. What the report says about your company, your customers&apos; calls and your next steps stays out.</p>
          <button type="button" onClick={() => act.run('trends', { action: 'trends', quarter: report.quarter }, 'Written. Read it, then add your take.')} disabled={busy || nameless} className={PRIMARY}>{act.busy && doing === 'trends' ? 'Writing\u2026' : 'Write this issue'}</button>
          {act.busy && doing === 'trends' && WRITING}
        </div>
      ) : (
        <p className="text-sm text-dim">There is no trend report yet. Each quarter&apos;s is written by itself after the quarter ends. To have one sooner, write it on the <Link href="/dashboard/trends" className={LINK}>Trends page</Link>, then come back.</p>
      ))}
      {way === 'file' && <div className="text-sm">{nameless ? <p className="text-dim">Give the issue a title first.</p> : <LoadIssue act={act} label="Choose the file" />}</div>}
      {way === 'blank' && <button type="button" onClick={() => act.run('blank', { action: 'blank' }, 'Ready to write.')} disabled={busy || nameless} className={PRIMARY}>{busy && doing === 'blank' ? 'Opening\u2026' : 'Open a blank page'}</button>}
      {again && <button type="button" onClick={onDone} disabled={busy} className={SECONDARY}>Cancel</button>}
      {(['write', 'trends', 'load', 'blank'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
    </section>
  )
}

/** Picking one fills in the topic, which the person can still change. The signal itself is never written about. */
function Signals({ signals, picked, pick, busy }: { signals: StrongSignal[]; picked: string | null; pick: (signal: StrongSignal) => void; busy: boolean }) {
  return (
    <div className="space-y-2">
      <h5 id="signals-title" className="text-sm text-ink">Or start from one of your strongest recent signals</h5>
      <p className="text-sm text-dim">Only your team sees these. Pick one, and Distill words the question behind it for readers, without naming anyone.</p>
      <ul aria-labelledby="signals-title" className="divide-y divide-edge-dim border-y border-edge-dim">
        {signals.map((s) => (
          <li key={s.id}>
            <button type="button" aria-pressed={picked === s.id} disabled={busy} onClick={() => pick(s)} className={`block w-full px-3 py-3 text-left text-sm leading-relaxed ${picked === s.id ? 'bg-accent-wash text-ink' : 'text-dim hover:bg-panel-alt hover:text-ink'} ${busy && picked !== s.id ? 'opacity-60' : ''}`}>
              {s.statement}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
