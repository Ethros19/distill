'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { KeptRow } from '@/lib/kept-issues'
import type { LastEdit } from '@/lib/last-edit'
import type { Review, StoryPictures, Week } from '@/lib/newsletter'
import { showsAuthor } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import type { SeriesOption } from '@/lib/series'
import { pointsOf, type TopicWords } from '@/lib/topic-issue'
import { SEND_WHEN, closeSend, dayLabel, nextIssue, nextSend, type Rhythm, type Send } from '@/lib/send-time'
import { PRIMARY, people } from './act'
import { ChoicesPanel, type Picked } from './choices-panel'
import { FormatPanel, NextIssue } from './format-panel'
import { LastEdited } from './last-edited'
import { Note } from './note'
import { Preview } from './preview'
import { SaveFile } from './save-file'
import { SendSteps, type Step } from './send-steps'
import { StoriesPanel } from './stories-panel'
import { ReadersPanel } from './readers-panel'
import { TakePanel } from './take-panel'
import { TopicPanel, wordsOf } from './topic-panel'
import { post, useAct } from './use-act'
import { useKept } from './use-kept'
import { when } from './when'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'
/** sends: the extra issues that went out or are scheduled */
export function NewsletterReview({ review, rhythm, series: { all: series, due, another }, sends, post: blogPost, pictures, week, last, next, kept, people: team, you, yourEmail, pageAuthor, readersOpen }: { review: Review; rhythm: Rhythm; /** due: whose turn it is. another: the one to write next beside the issues there are. */ series: { all: SeriesOption[]; due: string | null; another: string | null }; sends: Send[]; /** The blog post that goes with it */ post: string | null; pictures: StoryPictures | null; week: Week | null; last: LastEdit | undefined; next: Omit<Picked, 'place'> | null; /** Null where there is no choosing */ kept: KeptRow[] | null; people: Person[]; you: string; yourEmail: string; pageAuthor: string; readersOpen: boolean }) {
  const savedTake = review.draft?.take ?? ''
  const savedBy = review.draft?.takeBy ?? null
  const savedHeading = review.draft?.takeHeading ?? ''
  // A new one is from whoever is writing it, until they say otherwise. The key holds what is saved, so a take that was loaded from a file shows.
  const [{ take, by, heading }, setForm] = useKept(`take:${review.draft?.id}:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  /** The issue about one story, when that is its format */
  const issue = week?.format === 'topic' ? week.issue : null
  const choosing = week?.format === 'topic' && !issue
  const [words, setWords] = useKept<TopicWords | null>(`words:${week?.id}:${issue?.savedAt}`, issue && wordsOf(issue))
  const [name, setName] = useState('')
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [step, setStep] = useState<Step | null>(null)
  /** The usual time, unless a newer draft is written before it */
  const [slot] = useState(() => nextSend(new Date(), rhythm))
  /** The Monday that starts the next issue */
  const [nextDay] = useState(() => dayLabel(nextIssue(new Date(), rhythm)))
  const { draft } = review
  const readers = review.readers.filter((r) => !r.unsubscribed).length
  const waiting = draft?.status === 'draft'
  const wordsUnsaved = issue !== null && JSON.stringify(words) !== JSON.stringify(wordsOf(issue))
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const author = team.find((p) => p.id === savedBy?.id)
  // An email that leads to the page shows no name or photo
  const takeStale = Boolean(savedTake && draft?.html && !draft.address && author && !showsAuthor(draft.html, author))
  const unsaved = takeUnsaved || wordsUnsaved
  // The blog post always has the latest stories, so its email has to list the same ones
  const behind = week?.behind || (pictures?.stale && draft?.address != null)
  const canSend = waiting && !unsaved && !choosing && !behind && draft.html !== null && draft.ownList && readers > 0

  const act = useAct(
    (body) => post('/api/settings/newsletter', body),
    () => {
      setStep(null)
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
  const { busy, doing } = act
  const makeDraft = (at: string) => act.run(at, { action: 'draft' }, 'The draft is up to date.')
  const near = (at: Date) => {
    const close = closeSend(at, sends)
    return close && `${close.name} ${Date.parse(close.at) > Date.now() ? 'goes' : 'went'} out ${when(close.at)}. That is less than a day from this one.`
  }
  const readersLink = <a href="#readers" className={LINK}>{people(readers)}</a>
  const editing = (waiting || pictures !== null || issue !== null) && !choosing

  const takePanel = waiting && (
    <TakePanel
      about={issue ? 'story' : 'week'}
      heading={heading}
      setHeading={(heading) => setForm({ take, by, heading })}
      questions={issue?.questions}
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
      people={team}
      pageAuthor={pageAuthor}
      former={savedBy && !team.some((p) => p.id === savedBy.id) ? savedBy : null}
      changed={takeUnsaved}
      stale={takeStale}
      act={act}
    />
  )

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* The issue, named by the line readers see first */}
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{choosing ? 'What is this issue about?' : draft ? draft.subject || 'No subject' : 'No draft yet'}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim" suppressHydrationWarning>
            {choosing && 'Pick a topic below and Distill writes the issue. Or send a survey of the news instead.'}
            {!choosing && !draft && (issue ? 'The issue is written. Create the draft to preview, test and send it.' : `The next one is made on ${nextDay}. You can also make one now from the latest news.`)}
            {!choosing && waiting && (
              <>
                <span className="font-medium text-ink">Waiting for your review.</span>{' '}
                {readers > 0 ? <>It goes to {readersLink} once you approve it. {!slot && (issue ? `If you haven't sent it by ${nextDay}, it stays on as the next draft.` : `A newer draft is written on ${nextDay}, for you to approve for ${SEND_WHEN}.`)}</> : <>Nobody is on the list yet. <a href="#readers" className={LINK}>Add readers</a></>}
              </>
            )}
            {draft && !waiting && (
              <>
                <span className="font-medium text-ink">{draft.status === 'scheduled' ? 'Scheduled.' : draft.status === 'canceled' ? 'Cancelled.' : draft.status === 'queued' ? 'Sending.' : 'Sent.'}</span>{' '}
                {draft.status === 'scheduled' && draft.scheduledAt ? `${draft.address ? 'The blog post and the email go' : 'Goes'} out ${when(draft.scheduledAt)}. To stop ${draft.address ? 'both, cancel the email in Resend, then reload this page' : 'it, open it in Resend'}. ` : ''}
                {draft.sentAt ? `Went out ${when(draft.sentAt)}. ` : ''}
                The next draft is made on {nextDay}.
              </>
            )}
          </p>
          {!choosing && (draft || issue) && <p className="mt-3"><LastEdited last={last} /></p>}
          {waiting && !choosing && behind && (
            <p className="mt-2 text-sm text-ink">
              The draft doesn&apos;t have your latest changes yet. <button onClick={() => makeDraft('preview')} disabled={busy} className={LINK}>Update the draft</button>
            </p>
          )}
          {waiting && !draft.ownList && <p className="mt-2 text-sm text-sig-high">In Resend, this draft is set to go to a different list. <a href="#readers" className="underline">Choose the list again</a> to fix that.</p>}
          {waiting && draft.html === null && <p className="mt-2 text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}
        </div>

        {/* Just above the preview, which is what they send */}
        <div className="space-y-3 lg:-mb-3 lg:max-w-sm lg:self-end">
          {!draft && !choosing && <button onClick={() => makeDraft('send')} disabled={busy} className={PRIMARY}>{busy && doing === 'send' ? 'Writing\u2026' : 'Create draft'}</button>}
          {waiting && !choosing && (
            <SendSteps
              step={step}
              setStep={setStep}
              act={act}
              version={draft.version}
              readers={readers}
              canSend={canSend}
              canTest={!unsaved && !behind && draft.html !== null}
              slot={slot}
              post={draft.address !== null}
              behind={pictures?.stale ? ' It goes without your latest changes to the stories.' : undefined}
              testBehind={pictures?.stale ? ' It goes without your latest changes to the stories, until you update the draft.' : undefined}
              near={near}
              yourEmail={yourEmail}
            >
              {issue && words && <SaveFile words={words} topic={issue.topic} series={issue.series} take={take} takeHeading={heading} picture={issue.picture} disabled={busy} />}
            </SendSteps>
          )}
          {!waiting && act.note?.bad && <Note note={act.note} at="send" />}
          {waiting && !choosing && unsaved && <p className="text-sm text-ink lg:text-right">{takeUnsaved ? 'Save your personal take first.' : 'Save your changes to the issue first.'}</p>}
        </div>
      </header>

      {week ? <FormatPanel week={week} series={series} due={due} act={act} /> : <NextIssue headline={next?.headline ?? null} on={nextDay} act={act} />}

      {kept && (
        <ChoicesPanel
          picked={issue ? { headline: issue.headline, topic: issue.topic, series: issue.series, points: pointsOf(issue).length, place: 'In the draft' } : week ? null : next && { ...next, place: 'Up next' }}
          kept={kept}
          series={series}
          another={another}
          held={week && week.format !== 'topic' ? 'This issue is a survey of the news. Choose Single topic above to use one of these.' : week && unsaved ? 'Save your changes to this issue before you swap it.' : null}
          act={act}
        />
      )}

      <div className={`grid items-start gap-6 ${choosing ? 'hidden' : ''} ${editing ? 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]' : ''}`}>
        {/* In the order of the email: the take under the opening, then the stories */}
        {editing && (
          <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
            {issue && words ? (
              <TopicPanel key={issue.savedAt} issue={issue} series={series} words={words} setWords={setWords} changed={wordsUnsaved} act={act}>{takePanel}</TopicPanel>
            ) : takePanel}
            {pictures && <StoriesPanel pictures={pictures} act={act} onUpdate={makeDraft} />}
          </div>
        )}

        <Preview draft={draft} post={choosing ? null : blogPost} empty="Your draft will show here." refresh="This replaces the draft with the latest news and email settings. Any changes made in Resend are lost." step={step} setStep={setStep} act={act} />
      </div>

      <ReadersPanel review={review} act={act} defaultOpen={readersOpen} />
    </div>
  )
}
