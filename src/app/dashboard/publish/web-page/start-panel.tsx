'use client'

import { Suspense, use, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Idea } from '@/lib/newsletter'
import type { SeriesOption } from '@/lib/series'
import type { SignalTopics, StartChoices } from '@/lib/signal-topics'
import { SeriesTag } from '../../components/series-tile'
import { FIELD, PRIMARY, SECONDARY } from '../act'
import { LoadIssue } from '../load-issue'
import { Note } from '../note'
import { SeriesChoice } from '../series-choice'
import { Ideas, Options, TopicBox, TwoColumns, WRITING } from '../start-parts'
import { post, useAct } from '../use-act'

export const ARTICLES_API = '/api/settings/articles'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

type Way = 'topic' | 'trends' | 'file' | 'blank'
const WAYS: { value: Way; title: string; text: string }[] = [
  { value: 'topic', title: 'From a topic', text: 'Distill reads the articles and writes it.' },
  { value: 'trends', title: 'From the trend report', text: 'A quarter\'s Macro Trend Report, for readers.' },
  { value: 'file', title: 'From a file', text: 'It was written somewhere else.' },
  { value: 'blank', title: 'A blank page', text: 'You write it yourself.' },
]

/** The ways to start an article. due: the series whose turn it is. article: the one that is written again, in place of its words. */
export function StartPanel({ choices, ideas, series, due, article, onDone }: { choices: StartChoices; ideas: Idea[]; series: SeriesOption[]; due: string | null; article?: { id: string; topic: string; series?: string }; onDone?: () => void }) {
  const router = useRouter()
  const [moving, startMove] = useTransition()
  const [way, setWay] = useState<Way>('topic')
  const [topic, setTopic] = useState(article?.topic ?? '')
  /** Undefined until someone picks one */
  const [picked, setPicked] = useState<string | null>()
  const inSeries = picked === undefined ? (article ? article.series ?? null : due) : picked
  const [quarter, setQuarter] = useState(choices.reports[0]?.quarter)
  const report = choices.reports.find((r) => r.quarter === quarter)
  /** The article that the last request wrote */
  const made = useRef<string | null>(null)

  const act = useAct(
    async (body) => {
      const { id } = await post(ARTICLES_API, { ...body, id: article?.id ?? null })
      made.current = typeof id === 'string' ? id : null
    },
    () =>
      startMove(() => {
        if (made.current && article) onDone?.()
        else if (made.current) router.push(`/dashboard/publish/web-page/${made.current}`)
        router.refresh()
      }),
    moving,
  )
  const { busy, doing } = act
  const writing = busy && (doing === 'write' || doing === 'pick')

  // One that was changed is no longer about the articles it came from
  const write = () => act.run('write', { action: 'write', topic: topic.trim(), articles: ideas.find((t) => t.topic === topic)?.market ?? [], series: inSeries }, 'Written.')
  // Two requests, since thinking of a theme takes a while too
  const surprise = () =>
    act.run('pick', async () => {
      const idea = await post(ARTICLES_API, { action: 'another-topic', series: inSeries })
      return { action: 'write', topic: idea.topic, articles: idea.market, series: inSeries === null ? null : idea.series ?? inSeries }
    }, 'Written.')

  return (
    <section aria-label={article ? 'Start it again' : 'Start an article'} className="overflow-hidden rounded-xl border border-edge bg-panel">
      <TwoColumns
        left={
          <>
            <div className="space-y-2">
              <h4 id="way-title" className="text-sm font-medium text-ink">{article ? 'Start it again' : 'Start from'}</h4>
              <Options name="way" labelledBy="way-title" options={WAYS.filter((w) => !article || w.value !== 'blank')} value={way} busy={busy} onChange={setWay} />
            </div>
            {article && <button type="button" onClick={onDone} disabled={busy} className={SECONDARY}>Cancel</button>}
          </>
        }
      >
        {article && <p className="text-sm text-ink">This replaces the words you have now, with any changes you made to them. {way !== 'file' ? 'Your take, your own moment and your sign-off stay.' : 'Your take stays, unless the file has one.'}</p>}
        {way === 'topic' && (
          <>
            <SeriesChoice id="write-series" series={series} value={inSeries} busy={busy} onChange={setPicked} />
            <div className="space-y-3">
              <TopicBox topic={topic} setTopic={setTopic} busy={busy} button={busy && doing === 'write' ? 'Writing\u2026' : 'Write this article'} write={write} />
              {!article && <p className="text-sm text-dim">No topic in mind? <button type="button" onClick={surprise} disabled={busy} className={LINK}>{busy && doing === 'pick' ? 'Writing\u2026' : 'Let Distill pick one and write it'}</button></p>}
            </div>
            {writing && WRITING}
            <Note note={act.note} at="write" />
            <Note note={act.note} at="pick" />
            <Ideas
              title={ideas.length > 0 ? 'Or pick an idea' : 'Need an idea?'}
              help={ideas.length > 0 ? 'From what Distill read lately.' : 'Distill can suggest some from what it read lately.'}
              action={<button type="button" onClick={() => act.run('topics', { action: 'topics' }, 'Here are some ideas.')} disabled={busy} className={SECONDARY}>{busy && doing === 'topics' ? 'Looking\u2026' : ideas.length > 0 ? 'Suggest others' : 'Suggest topics'}</button>}
              ideas={ideas.map((t) => ({
                key: t.topic,
                topic: t.topic,
                tag: t.series && <SeriesTag series={series.find((s) => s.id === t.series)} />,
                why: t.why,
                more: t.articles.length > 0 && <>From {t.articles.map((a, n) => <span key={a.url}>{n > 0 && ', '}<a href={a.url} target="_blank" rel="noreferrer" title={a.title} className={LINK}>{a.label}</a></span>)}</>,
              }))}
              topic={topic}
              pick={(topic) => {
                setTopic(topic)
                setPicked(ideas.find((t) => t.topic === topic)?.series ?? null)
              }}
              busy={busy}
            >
              {act.note?.bad && <div className="mt-3"><Note note={act.note} at="topics" /></div>}
            </Ideas>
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
                <select value={quarter} disabled={busy} onChange={(e) => setQuarter(e.target.value)} className={`${FIELD} mt-1 block`}>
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
            <button type="button" onClick={() => act.run('trends', { action: 'trends', quarter: report.quarter }, 'Written.')} disabled={busy} className={PRIMARY}>{busy && doing === 'trends' ? 'Writing\u2026' : 'Write this article'}</button>
            {busy && doing === 'trends' && WRITING}
          </div>
        ) : (
          <p className="text-sm text-dim">There is no trend report yet. Each quarter&apos;s is written by itself after the quarter ends. To have one sooner, write it on the <Link href="/dashboard/trends" className={LINK}>Trends page</Link>, then come back.</p>
        ))}
        {way === 'file' && <div className="text-sm"><LoadIssue act={act} label="Choose the file" /></div>}
        {way === 'blank' && <button type="button" onClick={() => act.run('blank', { action: 'blank' }, 'Ready to write.')} disabled={busy} className={PRIMARY}>{busy && doing === 'blank' ? 'Opening\u2026' : 'Open a blank page'}</button>}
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
      title="Or a question from your strongest signals"
      help="Readers only see the question. The signal under it stays with your team."
      ideas={signals.map((s) => ({ key: s.id, topic: s.topic, why: s.statement }))}
      topic={topic}
      pick={pick}
      busy={busy}
    />
  )
}
