'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { LastEdit } from '@/lib/last-edit'
import type { NextView } from '@/lib/next-issue'
import type { Person } from '@/lib/people'
import { SEND_WHEN } from '@/lib/send-time'
import type { SeriesOption } from '@/lib/series'
import type { TopicWords } from '@/lib/topic-issue'
import { ScreenFrame } from '../../components/screen-frame'
import { DANGER, DELETE, SECONDARY } from '../act'
import { Ask } from '../ask'
import { LastEdited } from '../last-edited'
import { Note } from '../note'
import { SaveFile } from '../save-file'
import { TakePanel } from '../take-panel'
import { TopicPanel, wordsOf } from '../topic-panel'
import { post, useAct } from '../use-act'
import { useKept } from '../use-kept'

const WEEKLY = '/api/settings/newsletter'
const LINK = 'text-accent hover:text-ink'

/** The issue that waits for its week, to read and change before it is a draft. on: the day it becomes one. */
export function NextReview({ next, series, on, last, people, you, pageAuthor }: { next: NextView; series: SeriesOption[]; on: string; last: LastEdit | undefined; people: Person[]; you: string; pageAuthor: string }) {
  const { issue, subject, html } = next
  const { take: savedTake, takeHeading: savedHeading, takeBy: savedBy } = next.take
  const [{ take, by, heading }, setForm] = useKept(`take:next:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  const [words, setWords] = useKept<TopicWords>(`words:next:${issue.savedAt}`, wordsOf(issue))
  const [name, setName] = useState('')
  const [asking, setAsking] = useState(false)
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const act = useAct(
    // A headshot belongs to the person, and the weekly issue decides what waits for it
    (body) => post('action' in body && (body.action === 'headshot' || body.action === 'drop-next') ? WEEKLY : `${WEEKLY}/next`, body),
    () => startRefresh(() => router.refresh()),
    refreshing,
  )
  const { busy, doing, note } = act
  const wordsUnsaved = JSON.stringify(words) !== JSON.stringify(wordsOf(issue))
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))

  return (
    <div className="space-y-6 sm:space-y-8">
      <Link href="/dashboard/publish" className={`inline-block text-sm ${LINK}`}>Back to the newsletter</Link>
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{subject}</h3>
          <p className="mt-3 max-w-2xl text-sm text-dim"><span className="font-medium text-ink">Ready for {on}.</span> The synthesis then puts it in a draft, with the changes you save here. Then you can test it and approve it for {SEND_WHEN}. Nothing goes out before that.</p>
          <p className="mt-3"><LastEdited last={last} /></p>
        </div>
        <div className="space-y-3 lg:-mb-3 lg:max-w-sm lg:self-end">
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <SaveFile words={words} topic={issue.topic} series={issue.series} take={take} takeHeading={heading} picture={issue.picture} disabled={busy} />
            <button type="button" onClick={() => setAsking(true)} disabled={busy} aria-expanded={asking} className={`${DELETE} px-4 py-2`}>Take it out</button>
          </div>
          {asking && (
            <Ask question="Take this issue out? Its words and your take are deleted, and the next issue starts without it. To keep it, choose Save as file first.">
              <button
                type="button"
                disabled={busy}
                className={DANGER}
                onClick={async () => {
                  if (await act.run('drop', { action: 'drop-next' }, 'Taken out.')) router.push('/dashboard/publish')
                }}
              >
                {busy && doing === 'drop' ? 'Taking it out\u2026' : 'Take it out'}
              </button>
              <button type="button" onClick={() => setAsking(false)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          <Note note={note} at="drop" />
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
          <TopicPanel key={issue.savedAt} issue={issue} series={series} words={words} setWords={setWords} changed={wordsUnsaved} drafted={false} act={act}>
            <TakePanel
              about="story"
              heading={heading}
              setHeading={(heading) => setForm({ take, by, heading })}
              questions={issue.questions}
              saved={savedTake}
              take={take}
              setTake={(take) => setForm({ take, by, heading })}
              by={by}
              setBy={(id) => {
                setForm({ take, by: id, heading })
                setName('')
              }}
              name={name}
              setName={setName}
              people={people}
              pageAuthor={pageAuthor}
              former={savedBy && !people.some((p) => p.id === savedBy.id) ? savedBy : null}
              changed={takeUnsaved}
              stale={false}
              drafted={false}
              undrafted="Saved. The draft will have it."
              act={act}
            />
          </TopicPanel>
        </div>
        <section aria-label="Preview" className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-28">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-edge px-4 py-3 text-sm">
            <p className="text-dim">{wordsUnsaved || takeUnsaved ? 'Preview, without the changes you haven\u2019t saved' : 'Preview'}</p>
            <Link href="/dashboard/settings/email" className={LINK}>Change how it looks</Link>
          </div>
          <ScreenFrame title="Next issue preview" html={html} height="h-[75vh] lg:h-[calc(100vh-18.5rem)] lg:min-h-96" />
        </section>
      </div>
    </div>
  )
}
