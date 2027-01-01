'use client'

import { useState } from 'react'
import type { LastEdit } from '@/lib/last-edit'
import type { Review, StoryPictures, Week } from '@/lib/newsletter'
import { showsAuthor } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import type { SeriesOption } from '@/lib/series'
import { SEND_WHEN, closeSend, dayLabel, nextIssue, nextSend, type Rhythm, type Send } from '@/lib/send-time'
import { PRIMARY, people } from '../act'
import { LastEdited } from '../last-edited'
import { Note } from '../note'
import { Preview } from '../preview'
import { ReadersPanel } from '../readers-panel'
import { SendSteps, type Step } from '../send-steps'
import { StoriesPanel } from '../stories-panel'
import { TakePanel } from '../take-panel'
import { useKept } from '../use-kept'
import { when } from '../when'
import { LeadPicker, type Candidate } from './lead-picker'
import { useNewsletter } from './use-newsletter'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

/** The next newsletter when it is a survey of the news, without an article. sends: the emails of articles that went out or are scheduled. */
export function SurveyReview({ review, rhythm, sends, post, pictures, week, last, articles, series, people: team, you, yourEmail, pageAuthor, readersOpen }: { review: Review; rhythm: Rhythm; sends: Send[]; /** The blog post that goes with it */ post: string | null; pictures: StoryPictures | null; week: Week | null; last: LastEdit | undefined; articles: Candidate[]; series: SeriesOption[]; people: Person[]; you: string; yourEmail: string; pageAuthor: string; readersOpen: boolean }) {
  const savedTake = review.draft?.take ?? ''
  const savedBy = review.draft?.takeBy ?? null
  const savedHeading = review.draft?.takeHeading ?? ''
  // A new one is from whoever is writing it, until they say otherwise
  const [{ take, by, heading }, setForm] = useKept(`take:${review.draft?.id}:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  const [name, setName] = useState('')
  const [step, setStep] = useState<Step | null>(null)
  /** The usual time, unless a newer draft is written before it */
  const [slot] = useState(() => nextSend(new Date(), rhythm))
  /** The Monday that starts the next issue */
  const [nextDay] = useState(() => dayLabel(nextIssue(new Date(), rhythm)))
  const act = useNewsletter(null, () => setStep(null))
  const { busy, doing } = act
  const { draft } = review
  const readers = review.readers.filter((r) => !r.unsubscribed).length
  const waiting = draft?.status === 'draft'
  const unsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const author = team.find((p) => p.id === savedBy?.id)
  // An email that leads to the page shows no name or photo
  const takeStale = Boolean(savedTake && draft?.html && !draft.address && author && !showsAuthor(draft.html, author))
  // The blog post always has the latest stories, so its email has to list the same ones
  const behind = week?.behind || (pictures?.stale && draft?.address != null)
  const canSend = waiting && !unsaved && !behind && draft.html !== null && draft.ownList && readers > 0
  const makeDraft = (at: string) => act.run(at, { action: 'draft' }, 'The draft is up to date.')
  const near = (at: Date) => {
    const close = closeSend(at, sends)
    return close && `${close.name} ${Date.parse(close.at) > Date.now() ? 'goes' : 'went'} out ${when(close.at)}. That is less than a day from this one.`
  }
  const editing = waiting || pictures !== null

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* The issue, named by the line readers see first */}
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{draft ? draft.subject || 'No subject' : 'No draft yet'}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim" suppressHydrationWarning>
            {!draft && `The next survey of the news is written on ${nextDay}. You can also make one now from the latest news.`}
            {waiting && (
              <>
                <span className="font-medium text-ink">A survey of the news, waiting for your review.</span>{' '}
                {readers > 0 ? <>It goes to <a href="#readers" className={LINK}>{people(readers)}</a> once you approve it. {!slot && `A newer draft is written on ${nextDay}, for you to approve for ${SEND_WHEN}.`}</> : <>Nobody is on the list yet. <a href="#readers" className={LINK}>Add readers</a></>}
              </>
            )}
            {draft && !waiting && (
              <>
                <span className="font-medium text-ink">{draft.status === 'scheduled' ? 'Scheduled.' : draft.status === 'canceled' ? 'Cancelled.' : draft.status === 'queued' ? 'Sending.' : 'Sent.'}</span>{' '}
                {draft.status === 'scheduled' && draft.scheduledAt ? `${draft.address ? 'The blog post and the email go' : 'Goes'} out ${when(draft.scheduledAt)}. To stop ${draft.address ? 'both, cancel the email in Resend, then reload this page' : 'it, open it in Resend'}. ` : ''}
                {draft.sentAt ? `Went out ${when(draft.sentAt)}. ` : ''}
              </>
            )}
          </p>
          {draft && <p className="mt-3"><LastEdited last={last} /></p>}
          {waiting && behind && (
            <p className="mt-2 text-sm text-ink">
              The draft doesn&apos;t have your latest changes yet. <button onClick={() => makeDraft('preview')} disabled={busy} className={LINK}>Update the draft</button>
            </p>
          )}
          {waiting && !draft.ownList && <p className="mt-2 text-sm text-sig-high">In Resend, this draft is set to go to a different list. <a href="#readers" className="underline">Choose the list again</a> to fix that.</p>}
          {waiting && draft.html === null && <p className="mt-2 text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}
        </div>

        <div className="space-y-3 lg:max-w-md">
          {!draft && <button onClick={() => makeDraft('send')} disabled={busy} className={PRIMARY}>{busy && doing === 'send' ? 'Writing\u2026' : 'Create draft'}</button>}
          {waiting && (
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
            />
          )}
          {!waiting && act.note?.bad && <Note note={act.note} at="send" />}
          {waiting && unsaved && <p className="text-sm text-ink lg:text-right">Save your personal take first.</p>}
        </div>
      </header>

      <div className={`grid items-start gap-6 ${editing ? 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]' : ''}`}>
        {/* In the order of the email: the take under the opening, then the stories */}
        {editing && (
          <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
            {waiting && (
              <TakePanel
                about="week"
                heading={heading}
                setHeading={(heading) => setForm({ take, by, heading })}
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
                changed={unsaved}
                stale={takeStale}
                act={act}
              />
            )}
            {pictures && <StoriesPanel pictures={pictures} act={act} onUpdate={makeDraft} />}
          </div>
        )}
        <Preview draft={draft} post={post} empty="Your draft will show here." refresh="This replaces the draft with the latest news and email settings. Any changes made in Resend are lost." step={step} setStep={setStep} act={act} />
      </div>

      <div className="max-w-3xl">
        <LeadPicker articles={articles} current={null} series={series} survey={false} title="Lead with an article instead" help="It takes the place of this survey in the next newsletter. Choosing one makes the email for you to read. It sends nothing." held={unsaved ? 'Save your personal take first.' : null} act={act} />
      </div>

      <ReadersPanel review={review} act={act} defaultOpen={readersOpen} />
    </div>
  )
}
