'use client'

import Link from 'next/link'
import { useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { Review, StoryPictures, Week } from '@/lib/newsletter'
import { showsAuthor } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import type { TopicWords } from '@/lib/topic-issue'
import { SEND_WHEN, nextSend, sendLabel } from '@/lib/send-time'
import { FIELD, PRIMARY, SECONDARY, people, type Act } from './act'
import { FormatPanel, NextIssue } from './format-panel'
import { Note, type NoteState } from './note'
import { StoriesPanel } from './stories-panel'
import { ReadersPanel } from './readers-panel'
import { TakePanel } from './take-panel'
import { TopicPanel, wordsOf } from './topic-panel'
import { useKept } from './use-kept'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A question asked where the button was, with its answers */
function Ask({ question, children }: { question: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 rounded-lg border border-edge bg-panel p-4">
      <div className="text-sm text-ink">{question}</div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export function NewsletterReview({ review, pictures, week, next, people: team, you, yourEmail, pageAuthor, readersOpen }: { review: Review; pictures: StoryPictures | null; week: Week | null; next: string | null; people: Person[]; you: string; yourEmail: string; pageAuthor: string; readersOpen: boolean }) {
  const savedTake = review.draft?.take ?? ''
  const savedBy = review.draft?.takeBy ?? null
  const savedHeading = review.draft?.takeHeading ?? ''
  // A new one is from whoever is writing it, until they say otherwise. The key holds what is saved, so a take that was loaded from a file shows.
  const [{ take, by, heading }, setForm] = useKept(`take:${review.draft?.id}:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  /** The issue about one story, when that is this week's format */
  const issue = week?.format === 'topic' ? week.issue : null
  const choosing = week?.format === 'topic' && !issue
  const [words, setWords] = useKept<TopicWords | null>(`words:${week?.id}:${issue?.savedAt}`, issue && wordsOf(issue))
  const [name, setName] = useState('')
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [working, setWorking] = useState(false)
  const [doing, setDoing] = useState<string | null>(null)
  const [note, setNote] = useState<NoteState | null>(null)
  const [step, setStep] = useState<'approve' | 'send' | 'schedule' | 'test' | 'refresh' | null>(null)
  const [testTo, setTestTo] = useState(yourEmail)
  const [at, setAt] = useState('')
  /** The usual time, unless a newer draft is written before it */
  const [slot] = useState(() => nextSend(new Date()))
  const busy = working || refreshing
  const { draft } = review
  const readers = review.readers.filter((r) => !r.unsubscribed).length
  const waiting = draft?.status === 'draft'
  const wordsUnsaved = issue !== null && JSON.stringify(words) !== JSON.stringify(wordsOf(issue))
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const author = team.find((p) => p.id === savedBy?.id)
  const takeStale = Boolean(savedTake && draft?.html && author && !showsAuthor(draft.html, author))
  const unsaved = takeUnsaved || wordsUnsaved
  const canSend = waiting && !unsaved && !choosing && !week?.behind && draft.html !== null && draft.ownList && readers > 0

  const act: Act = {
    busy,
    doing,
    note,
    async run(at, body, done, noteAt = at) {
      setWorking(true)
      setDoing(at)
      setNote(null)
      try {
        const res = await fetch('/api/settings/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(typeof body === 'function' ? await body() : body) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
        setNote({ at: noteAt, text: done })
        setStep(null)
        startRefresh(() => router.refresh())
        return true
      } catch (e) {
        setNote({ at, text: e instanceof Error ? e.message : 'Something went wrong. Try again.', bad: true })
        return false
      } finally {
        setWorking(false)
      }
    },
  }
  const makeDraft = (at: string) => act.run(at, { action: 'draft' }, 'The draft is up to date.')
  const cancel = <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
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
      {/* This week's issue, named by the line readers see first */}
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{choosing ? 'What is this week\u2019s issue about?' : draft ? draft.subject || 'No subject' : 'No draft yet'}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim" suppressHydrationWarning>
            {choosing && 'Pick a topic below and Distill writes the issue. Or send a survey of the week instead.'}
            {!choosing && !draft && (issue ? 'The issue is written. Create the draft to preview, test and send it.' : 'The next weekly synthesis makes one. You can also make one now from the latest news.')}
            {!choosing && waiting && (
              <>
                <span className="font-medium text-ink">Waiting for your review.</span>{' '}
                {readers > 0 ? <>It goes to {readersLink} once you approve it. {!slot && (issue ? "If you haven't sent it by Monday, it stays on as next week's draft." : `Monday's synthesis writes a newer draft, for you to approve for ${SEND_WHEN}.`)}</> : <>Nobody is on the list yet. <a href="#readers" className={LINK}>Add readers</a></>}
              </>
            )}
            {draft && !waiting && (
              <>
                <span className="font-medium text-ink">{draft.status === 'scheduled' ? 'Scheduled.' : draft.status === 'canceled' ? 'Cancelled.' : draft.status === 'queued' ? 'Sending.' : 'Sent.'}</span>{' '}
                {draft.status === 'scheduled' && draft.scheduledAt ? `Goes out ${when(draft.scheduledAt)}. To stop it, open it in Resend. ` : ''}
                {draft.sentAt ? `Went out ${when(draft.sentAt)}. ` : ''}
                The next weekly synthesis makes a new draft.
              </>
            )}
          </p>
          {waiting && !choosing && week?.behind && (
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
          {waiting && !choosing && (step === null || step === 'refresh') && (
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {slot && <button onClick={() => setStep('approve')} disabled={!canSend || busy} className={PRIMARY}>Approve for Tuesday</button>}
              <button onClick={() => setStep('schedule')} disabled={!canSend || busy} className={SECONDARY}>{slot ? 'Another time' : 'Schedule'}</button>
              <button onClick={() => setStep('send')} disabled={!canSend || busy} className={SECONDARY}>Send now</button>
              <button onClick={() => setStep('test')} disabled={unsaved || week?.behind || draft.html === null || busy} className={SECONDARY}>Send a test</button>
            </div>
          )}
          {waiting && !choosing && unsaved && <p className="text-sm text-ink lg:text-right">{takeUnsaved ? 'Save your personal take first.' : 'Save your changes to the issue first.'}</p>}
          {waiting && step === 'approve' && slot && (
            <Ask question={<>Send this newsletter to {people(readers)} on {sendLabel(slot)}?{pictures?.stale && ' It goes without your latest changes to the stories.'}</>}>
              <button onClick={() => act.run('send', { action: 'send', version: draft.version, at: slot.toISOString() }, 'Approved.')} disabled={busy || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Approving\u2026' : 'Approve'}</button>
              {cancel}
            </Ask>
          )}
          {waiting && step === 'send' && (
            <Ask question={<>Send this newsletter to {people(readers)} now? You can&apos;t undo it.{pictures?.stale && ' It goes without your latest changes to the stories.'}</>}>
              <button onClick={() => act.run('send', { action: 'send', version: draft.version }, 'Sent.')} disabled={busy || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Sending\u2026' : `Send to ${people(readers)}`}</button>
              {cancel}
            </Ask>
          )}
          {waiting && step === 'schedule' && (
            <Ask
              question={
                <label className="block">
                  Send at
                  <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
                </label>
              }
            >
              <button onClick={() => act.run('send', { action: 'send', version: draft.version, at: new Date(at).toISOString() }, 'Scheduled.')} disabled={busy || !at || !canSend} className={PRIMARY}>{busy && doing === 'send' ? 'Scheduling\u2026' : `Schedule for ${people(readers)}`}</button>
              {cancel}
            </Ask>
          )}
          {waiting && step === 'test' && (
            <Ask
              question={
                <label className="block">
                  Send a test to
                  <input value={testTo} onChange={(e) => setTestTo(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
                  <span className="mt-1 block text-xs text-dim">Only these addresses get it, up to 5. Separate them with commas.{pictures?.stale && " It goes without your latest changes to the stories, until you update the draft."}</span>
                </label>
              }
            >
              <button onClick={() => act.run('test', { action: 'test', to: testTo.split(/[\s,;]+/).filter(Boolean) }, "Test sent. Check your inbox, and Gmail's Social or Promotions tab.")} disabled={busy || !testTo.trim()} className={PRIMARY}>{busy && doing === 'test' ? 'Sending\u2026' : 'Send test'}</button>
              {cancel}
            </Ask>
          )}
          <Note note={note} at="test" />
          {/* When it worked, the line under the headline says so */}
          {note?.bad && <Note note={note} at="send" />}
        </div>
      </header>

      {week ? <FormatPanel week={week} act={act} /> : <NextIssue headline={next} act={act} />}

      <div className={`grid items-start gap-6 ${choosing ? 'hidden' : ''} ${editing ? 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]' : ''}`}>
        {/* In the order of the email: the take under the opening, then the stories */}
        {editing && (
          <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
            {issue && words ? (
              <TopicPanel key={issue.savedAt} issue={issue} words={words} setWords={setWords} changed={wordsUnsaved} act={act}>{takePanel}</TopicPanel>
            ) : takePanel}
            {pictures && <StoriesPanel pictures={pictures} act={act} onUpdate={makeDraft} />}
          </div>
        )}

        <section aria-label="Preview" className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-28">
          <div className="space-y-3 border-b border-edge px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-sm">
              <p className="min-w-0 break-words text-dim">{draft ? <>From {draft.from}</> : 'Preview'}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                <Link href="/dashboard/settings/email" className={LINK}>Change how it looks</Link>
                {waiting && <button onClick={() => setStep('refresh')} disabled={busy} className={LINK}>Update with my latest email settings</button>}
                {draft && <a href={`https://resend.com/broadcasts/${draft.id}`} target="_blank" rel="noreferrer" className={LINK}>{waiting ? 'Edit in Resend' : 'Open in Resend'}</a>}
              </div>
            </div>
            {waiting && step === 'refresh' && (
              <Ask question="This replaces the draft with the latest news and email settings. Any changes made in Resend are lost.">
                <button onClick={() => makeDraft('preview')} disabled={busy} className={PRIMARY}>{busy && doing === 'preview' ? 'Updating\u2026' : 'Replace draft'}</button>
                {cancel}
              </Ask>
            )}
            <Note note={note} at="preview" />
          </div>
          {draft?.html ? (
            <iframe title="Newsletter preview" sandbox="" srcDoc={draft.html} className="block h-[75vh] w-full bg-white lg:h-[calc(100vh-15.5rem)] lg:min-h-96" />
          ) : (
            <p className="p-8 text-center text-sm text-dim">{draft ? 'Open it in Resend to read it.' : 'Your draft will show here.'}</p>
          )}
        </section>
      </div>

      <ReadersPanel review={review} act={act} defaultOpen={readersOpen} />
    </div>
  )
}
