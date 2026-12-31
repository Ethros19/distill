'use client'

import { Suspense, use, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { LABEL, LABEL_MAX } from '@/lib/extra-label'
import type { ReportChoice, SignalTopics, StartChoices } from '@/lib/signal-topics'
import { FIELD, PRIMARY, SECONDARY } from '../act'
import { LoadIssue } from '../load-issue'
import { Note } from '../note'
import { Ideas, Options, TopicBox, TwoColumns, WRITING } from '../start-parts'
import { post, useAct } from '../use-act'

export const EXTRA_API = '/api/settings/newsletter/extra'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

type Way = 'topic' | 'trends' | 'file' | 'blank'
const WAYS: { value: Way; title: string; text: string }[] = [
  { value: 'topic', title: 'From a topic', text: 'Distill reads the articles and writes it.' },
  { value: 'trends', title: 'From the trend report', text: 'A quarter\'s Macro Trend Report, for readers.' },
  { value: 'file', title: 'From a file', text: 'It was written somewhere else.' },
  { value: 'blank', title: 'A blank page', text: 'You write it yourself.' },
]

const trendsTitle = (report: ReportChoice) => `${report.label} trends`

/** The ways to start an extra issue. extra: one that was made but not started, or that is started again when it has words already. */
export function StartPanel({ choices, extra, again = false, onDone }: { choices: StartChoices; extra?: { id: string; label: string }; again?: boolean; onDone?: () => void }) {
  const router = useRouter()
  const [moving, startMove] = useTransition()
  const [label, setLabel] = useState(extra?.label ?? LABEL)
  const [way, setWay] = useState<Way>('topic')
  const [topic, setTopic] = useState('')
  const [quarter, setQuarter] = useState(choices.reports[0]?.quarter)
  const report = choices.reports.find((r) => r.quarter === quarter)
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
  const { busy, doing } = act
  const nameless = !label.trim()

  /** A title that nobody has changed follows what the issue starts from */
  function choose(next: Way, from = report) {
    const untouched = [LABEL, ...choices.reports.map(trendsTitle)].includes(label)
    if (untouched && !again) setLabel(next === 'trends' && from ? trendsTitle(from) : LABEL)
    setWay(next)
  }

  return (
    <section aria-label={again ? 'Start it again' : 'Start an issue'} className="overflow-hidden rounded-xl border border-edge bg-panel">
      <TwoColumns
        left={
          <>
            {!again && (
              <label className="block text-sm font-medium text-ink">
                Title
                <input value={label} maxLength={LABEL_MAX} disabled={busy} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} mt-2 block w-full font-normal`} />
                <span className="mt-1.5 block font-normal text-dim">Readers see this in place of the newsletter&apos;s name, in the subject line and at the top.</span>
              </label>
            )}
            <div className="space-y-2">
              <h4 id="way-title" className="text-sm font-medium text-ink">{again ? 'Start it again' : 'Start from'}</h4>
              <Options name="way" labelledBy="way-title" options={WAYS.filter((w) => !again || w.value !== 'blank')} value={way} busy={busy} onChange={(to) => choose(to)} />
            </div>
            {again && <button type="button" onClick={onDone} disabled={busy} className={SECONDARY}>Cancel</button>}
          </>
        }
      >
        {again && <p className="text-sm text-ink">This replaces the words you have now, with any changes you made to them. {way !== 'file' ? 'Your take, your own moment and your sign-off stay.' : 'Your take stays, unless the file has one.'}</p>}
        {way === 'topic' && (
          <>
            <TopicBox topic={topic} setTopic={setTopic} busy={busy} ready={!nameless} button={busy && doing === 'write' ? 'Writing\u2026' : 'Write this issue'} write={() => act.run('write', { action: 'write', topic: topic.trim() }, 'Written. Read it, then add your take.')} />
            {busy && doing === 'write' && WRITING}
            <Note note={act.note} at="write" />
            <Suspense fallback={<p role="status" className="text-sm text-dim">Finding the questions behind your strongest signals{'\u2026'}</p>}>
              <Signals found={choices.signals} topic={topic} pick={setTopic} busy={busy} />
            </Suspense>
          </>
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
            <button type="button" onClick={() => act.run('trends', { action: 'trends', quarter: report.quarter }, 'Written. Read it, then add your take.')} disabled={busy || nameless} className={PRIMARY}>{busy && doing === 'trends' ? 'Writing\u2026' : 'Write this issue'}</button>
            {busy && doing === 'trends' && WRITING}
          </div>
        ) : (
          <p className="text-sm text-dim">There is no trend report yet. Each quarter&apos;s is written by itself after the quarter ends. To have one sooner, write it on the <Link href="/dashboard/trends" className={LINK}>Trends page</Link>, then come back.</p>
        ))}
        {way === 'file' && <div className="text-sm">{nameless ? <p className="text-dim">Give the issue a title first.</p> : <LoadIssue act={act} label="Choose the file" />}</div>}
        {way === 'blank' && <button type="button" onClick={() => act.run('blank', { action: 'blank' }, 'Ready to write.')} disabled={busy || nameless} className={PRIMARY}>{busy && doing === 'blank' ? 'Opening\u2026' : 'Open a blank page'}</button>}
        {(['trends', 'load', 'blank'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
      </TwoColumns>
    </section>
  )
}

/** The question behind each signal, worded for readers. The signal itself is never written about. */
function Signals({ found, topic, pick, busy }: { found: Promise<SignalTopics>; topic: string; pick: (topic: string) => void; busy: boolean }) {
  const { signals, failed } = use(found)
  if (failed) return <p className="text-sm text-dim">Distill couldn&apos;t find the questions behind your signals just now. Reload the page to try again, or type a topic of your own.</p>
  if (signals.length === 0) return null
  return (
    <Ideas
      title="Or pick a question from your strongest signals"
      help="Readers only see the question. The signal under it stays with your team."
      ideas={signals.map((s) => ({ key: s.id, topic: s.topic, why: s.statement }))}
      topic={topic}
      pick={pick}
      busy={busy}
    />
  )
}
