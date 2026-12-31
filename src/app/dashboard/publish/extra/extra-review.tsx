'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { ExtraView } from '@/lib/extra-issues'
import type { LastEdit } from '@/lib/last-edit'
import { LABEL_MAX } from '@/lib/extra-label'
import { showsAuthor } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import { closeSend, closeUsual, sendLabel, type Rhythm, type Send } from '@/lib/send-time'
import type { StartChoices } from '@/lib/signal-topics'
import type { SeriesOption } from '@/lib/series'
import type { TopicWords } from '@/lib/topic-issue'
import { DANGER, DELETE, FIELD, SECONDARY, people } from '../act'
import { Ask } from '../ask'
import { LastEdited } from '../last-edited'
import { Note } from '../note'
import { Preview } from '../preview'
import { SaveFile } from '../save-file'
import { SendSteps, type Step } from '../send-steps'
import { TakePanel } from '../take-panel'
import { TopicPanel, wordsOf } from '../topic-panel'
import { post, useAct } from '../use-act'
import { useKept } from '../use-kept'
import { when } from '../when'
import { EXTRA_API, StartPanel } from './start-panel'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

/** An issue beside the regular one, from its first words to sending it. weekly: when the current regular issue goes or went out, if it has a time. */
export function ExtraReview({ extra, post: blogPost, series, rhythm, last, choices, readers, sends, weekly, people: team, you, yourEmail, pageAuthor }: { extra: ExtraView; /** The blog post that goes with it */ post: string | null; series: SeriesOption[]; rhythm: Rhythm; last: LastEdit | undefined; choices: StartChoices; readers: number; sends: Send[]; weekly: string | null; people: Person[]; you: string; yourEmail: string; pageAuthor: string }) {
  const { id, issue, draft, behind, out } = extra
  const { take: savedTake, takeHeading: savedHeading, takeBy: savedBy } = extra.take
  const [{ take, by, heading }, setForm] = useKept(`take:${id}:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  const [words, setWords] = useKept<TopicWords | null>(`words:${id}:${issue?.savedAt}`, issue && wordsOf(issue))
  const [label, setLabel] = useKept(`label:${id}:${extra.label}`, extra.label)
  const [name, setName] = useState('')
  const [step, setStep] = useState<Step | null>(null)
  const [again, setAgain] = useState(false)
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const act = useAct(
    // A headshot belongs to the person, not to this issue
    (body) => ('action' in body && body.action === 'headshot' ? post('/api/settings/newsletter', body) : post(EXTRA_API, { ...body, id })),
    () => {
      setStep(null)
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
  const { busy, doing, note } = act

  const waiting = draft?.status === 'draft'
  const wordsUnsaved = issue !== null && JSON.stringify(words) !== JSON.stringify(wordsOf(issue))
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const author = team.find((p) => p.id === savedBy?.id)
  const takeStale = Boolean(savedTake && draft?.html && !draft.address && author && !showsAuthor(draft.html, author))
  const nameUnsaved = label.trim() !== extra.label
  const unsaved = takeUnsaved || wordsUnsaved || nameUnsaved
  const ready = waiting && !unsaved && !behind && draft.html !== null
  const makeDraft = (at: string) => act.run(at, { action: 'draft' }, 'The draft is up to date.')
  const readersLink = <Link href="/dashboard/publish#readers" className={LINK}>{people(readers)}</Link>

  const saveFile = issue && words && <SaveFile words={words} topic={issue.topic} series={issue.series} take={take} takeHeading={heading} picture={issue.picture} disabled={busy} />
  const deleteButton = <button type="button" onClick={() => setStep('delete')} disabled={busy} className={`${DELETE} px-4 py-2`}>Delete</button>

  function near(at: Date): string | null {
    const close = closeSend(at, sends)
    if (close) return `${close.name} ${Date.parse(close.at) > Date.now() ? 'goes' : 'went'} out ${when(close.at)}. That is less than a day from this one.`
    const usual = closeUsual(at, weekly, rhythm)
    return usual && `Your regular issue usually goes out ${sendLabel(usual)}. That is less than a day from this one.`
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{draft?.subject || issue?.headline || (issue ? 'Not written yet' : extra.label)}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim" suppressHydrationWarning>
            {!issue && 'Choose how to start. The regular issue carries on as usual.'}
            {issue && !out && !waiting && (extra.written ? 'The issue is written. Create the draft to preview, test and send it.' : 'Write a subject and a story, then save them to see the draft.')}
            {!out && waiting && (
              <>
                <span className="font-medium text-ink">Waiting for your review.</span>{' '}
                {readers > 0 ? <>It goes to {readersLink} once you send it, and stays here until then. The regular issue carries on as usual.</> : <>Nobody is on the list yet. <Link href="/dashboard/publish#readers" className={LINK}>Add readers</Link></>}
              </>
            )}
            {out && (
              <>
                <span className="font-medium text-ink">{draft?.status === 'scheduled' ? 'Scheduled.' : draft?.status === 'queued' ? 'Sending.' : 'Sent.'}</span>{' '}
                {draft?.status === 'scheduled' && draft.scheduledAt ? `${draft.address ? 'The blog post and the email go' : 'Goes'} out ${when(draft.scheduledAt)}. To stop ${draft.address ? 'both, cancel the email in Resend, then reload this page' : 'it, open it in Resend'}.` : ''}
                {draft?.sentAt ? `Went out ${when(draft.sentAt)}.` : ''}
              </>
            )}
          </p>
          {issue && <p className="mt-3 empty:hidden"><LastEdited last={last} /></p>}
          {issue && extra.written && behind && !out && (
            <p className="mt-2 text-sm text-ink">
              {waiting && <>The draft doesn&apos;t have your latest changes yet. </>}
              <button onClick={() => makeDraft('preview')} disabled={busy} className={LINK}>{waiting ? 'Update the draft' : 'Create draft'}</button>
            </p>
          )}
          {waiting && !draft.ownList && <p className="mt-2 text-sm text-sig-high">In Resend, this draft is set to go to a different list. <Link href="/dashboard/publish#readers" className="underline">Choose the list again</Link> to fix that.</p>}
          {waiting && draft.html === null && <p className="mt-2 text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}
        </div>
        <div className="space-y-3 lg:-mb-3 lg:max-w-2xl lg:self-end">
          {waiting && <SendSteps step={step} setStep={setStep} act={act} version={draft.version} readers={readers} canSend={ready && draft.ownList && readers > 0} canTest={ready} post={draft.address !== null} near={near} yourEmail={yourEmail}>{saveFile}{deleteButton}</SendSteps>}
          {!waiting && !out && step !== 'delete' && <div className="flex flex-wrap gap-2 lg:justify-end">{extra.written && saveFile}{deleteButton}</div>}
          {!out && step === 'delete' && (
            <div className="lg:max-w-sm"><Ask question="Delete this issue, with its words and your take? You can't undo it.">
              <button
                type="button"
                onClick={async () => {
                  if (await act.run('delete', { action: 'delete' }, 'Deleted.')) router.push('/dashboard/publish/extra')
                }}
                disabled={busy}
                className={DANGER}
              >
                {busy && doing === 'delete' ? 'Deleting\u2026' : 'Delete it'}
              </button>
              <button type="button" onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask></div>
          )}
          <Note note={note} at="delete" />
          {waiting && unsaved && <p className="text-sm text-ink lg:text-right">{nameUnsaved ? 'Save the title first.' : takeUnsaved ? 'Save your personal take first.' : 'Save your changes to the issue first.'}</p>}
        </div>
      </header>

      {!issue && !out && <StartPanel choices={choices} extra={extra} />}

      {issue && !out && (again ? (
        <StartPanel choices={choices} extra={extra} again onDone={() => setAgain(false)} />
      ) : (
        <div className="max-w-3xl space-y-3 rounded-xl border border-edge bg-panel p-5 text-sm">
          <label className="block text-ink">
            Title of this issue
            <input value={label} maxLength={LABEL_MAX} disabled={busy} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
            <span className="mt-1 block text-dim">Readers see this in place of the newsletter&apos;s name: first in the subject line, and at the top of the email.</span>
          </label>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {nameUnsaved && <button type="button" onClick={() => act.run('label', { action: 'label', label }, 'Title saved.')} disabled={busy || !label.trim()} className={SECONDARY}>{busy && doing === 'label' ? 'Saving\u2026' : 'Save the title'}</button>}
            <button type="button" onClick={() => setAgain(true)} disabled={busy || unsaved} className={LINK}>Start again from a topic, the trend report or a file</button>
          </div>
          <Note note={note} at="label" />
        </div>
      ))}

      {issue && (
        <div className={`grid items-start gap-6 ${out ? '' : 'lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]'}`}>
          {!out && words && (
            <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
              <TopicPanel key={issue.savedAt} issue={issue} series={series} words={words} setWords={setWords} changed={wordsUnsaved} act={act}>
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
                  people={team}
                  pageAuthor={pageAuthor}
                  former={savedBy && !team.some((p) => p.id === savedBy.id) ? savedBy : null}
                  changed={takeUnsaved}
                  stale={takeStale}
                  drafted={extra.written}
                  act={act}
                />
              </TopicPanel>
            </div>
          )}
          <Preview draft={draft} post={blogPost} empty="Your draft will show here once it has a subject and a story." refresh="This replaces the draft with your latest email settings. Any changes made in Resend are lost." step={step} setStep={setStep} act={act} />
        </div>
      )}
    </div>
  )
}
