'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { EmailView } from '@/lib/articles'
import { LABEL_MAX } from '@/lib/email-title'
import type { Review } from '@/lib/newsletter'
import { closeSend, issueSend, type Rhythm, type Send } from '@/lib/send-time'
import type { SeriesOption } from '@/lib/series'
import { FIELD, PRIMARY, SECONDARY, people } from '../act'
import { Note } from '../note'
import { Preview } from '../preview'
import { ReadersPanel } from '../readers-panel'
import { SendSteps, type Step } from '../send-steps'
import { useKept } from '../use-kept'
import { when } from '../when'
import { LeadPicker, type Candidate } from './lead-picker'
import { useNewsletter } from './use-newsletter'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

/** The next newsletter, which leads with an article. Its words are changed on the Web page tab. lead: null until someone chooses one. published: readers of the web page have it already. off: it was taken off the page, so its email has all of it. */
export function EmailReview({ review, lead, published, off, post, articles, series, survey, rhythm, sends, name, yourEmail, readersOpen }: { review: Review; lead: EmailView | null; published: boolean; off: boolean; /** The blog post it leads to */ post: string | null; articles: Candidate[]; series: SeriesOption[]; survey: boolean; rhythm: Rhythm; sends: Send[]; /** What the newsletter is called */ name: string; yourEmail: string; readersOpen: boolean }) {
  const [step, setStep] = useState<Step | null>(null)
  const [label, setLabel] = useKept(`label:${lead?.id}:${lead?.label}`, lead?.label ?? '')
  /** The usual time in a week with a newsletter */
  const [slot] = useState(() => issueSend(new Date(), rhythm))
  const act = useNewsletter(lead?.id ?? null, () => setStep(null))
  const { busy, doing, note } = act
  const readers = review.readers.filter((r) => !r.unsubscribed).length
  const draft = lead?.draft ?? null
  const waiting = draft?.status === 'draft'
  const unsaved = lead !== null && label.trim() !== lead.label
  const ready = waiting && !unsaved && !lead?.behind && draft.html !== null
  const makeDraft = (at: string) => act.run(at, { action: 'draft' }, 'The draft is up to date.')
  const near = (at: Date) => {
    const close = closeSend(at, sends)
    return close && `${close.name} ${Date.parse(close.at) > Date.now() ? 'goes' : 'went'} out ${when(close.at)}. That is less than a day from this one.`
  }
  const readersPanel = <ReadersPanel review={review} act={act} defaultOpen={readersOpen} />

  const picker = (
    <LeadPicker
      articles={articles}
      current={lead?.id ?? null}
      series={series}
      survey={survey}
      title={!lead ? 'Choose an article' : lead.out ? 'Choose the next one' : 'Lead with another article'}
      help={lead && !lead.out ? 'The one you have now stays under Web page.' : 'Any article can lead a newsletter, whether it is published or still a draft. Choosing one makes the email for you to read. It sends nothing.'}
      held={unsaved ? 'Save the title first.' : null}
      act={act}
    />
  )

  if (!lead) {
    return (
      <div className="space-y-6 sm:space-y-8">
        <header>
          <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">What does the next newsletter lead with?</h3>
        </header>
        <div className="max-w-3xl">{picker}</div>
        {readersPanel}
      </div>
    )
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{draft?.subject || lead.headline || 'Not written yet'}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim" suppressHydrationWarning>
            {lead.out ? (
              <>
                <span className="font-medium text-ink">{draft?.status === 'scheduled' ? 'Scheduled.' : draft?.status === 'queued' ? 'Sending.' : 'Sent.'}</span>{' '}
                {draft?.status === 'scheduled' && draft.scheduledAt && `${draft.address && !published ? 'The blog post and the email go' : 'Goes'} out ${when(draft.scheduledAt)}. To stop it, cancel the email in Resend, then reload this page.`}
                {draft?.sentAt && `Went out ${when(draft.sentAt)}.`}
              </>
            ) : waiting ? (
              <>
                <span className="font-medium text-ink">Waiting for your review.</span>{' '}
                {readers > 0 ? <>It goes to <a href="#readers" className={LINK}>{people(readers)}</a> once you approve it, and stays here until then.</> : <>Nobody is on the list yet. <a href="#readers" className={LINK}>Add readers</a></>}
              </>
            ) : 'The email has no draft yet. Make one to read it, test it and send it.'}
          </p>
          {waiting && lead.behind && (
            <p className="mt-2 text-sm text-ink">
              The draft doesn&apos;t have your latest changes yet.{' '}
              <button type="button" onClick={() => makeDraft('preview')} disabled={busy} className={LINK}>Update the draft</button>
            </p>
          )}
          {waiting && !draft.ownList && <p className="mt-2 text-sm text-sig-high">In Resend, this draft is set to go to a different list. <a href="#readers" className="underline">Choose the list again</a> to fix that.</p>}
          {waiting && draft.html === null && <p className="mt-2 text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}
        </div>
        <div className="space-y-3 lg:max-w-md">
          {waiting && <SendSteps step={step} setStep={setStep} act={act} version={draft.version} readers={readers} canSend={ready && draft.ownList && readers > 0} canTest={ready} slot={slot} post={draft.address !== null && !published} near={near} yourEmail={yourEmail} />}
          {!lead.out && !waiting && <button type="button" onClick={() => makeDraft('draft')} disabled={busy} className={PRIMARY}>{busy && doing === 'draft' ? 'Making it\u2026' : 'Make the email'}</button>}
          {!waiting && <Note note={note} at="draft" />}
          {waiting && unsaved && <p className="text-sm text-ink lg:text-right">Save the title first.</p>}
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="space-y-6">
          <section aria-labelledby="article-title" className="space-y-4 rounded-xl border border-edge bg-panel p-4 text-sm sm:p-5">
            <div className="space-y-2">
              <h4 id="article-title" className="text-dim">{lead.out ? 'Led with' : 'Leads with'}</h4>
              <p className="font-medium text-ink">{lead.headline || 'An article without a headline'}</p>
              <p className="text-dim">
                {published ? 'It is on your web page, and the email leads readers there.'
                  : lead.out ? ''
                  : off ? 'You took it off your web page, so the email has the whole article.'
                  : post !== null ? 'It is published on your web page when this email goes out, unless you publish it first.'
                  : 'Your web page is off, so the email has the whole article.'}
              </p>
              <Link href={`/dashboard/publish/web-page/${lead.id}`} className={`inline-block ${LINK}`}>{lead.out ? 'Open the article' : 'Edit or publish the article'}</Link>
            </div>
            {!lead.out && (
              <form
                className="space-y-2 border-t border-edge pt-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  act.run('label', { action: 'label', label }, 'Title saved.')
                }}
              >
                <label className="block text-ink">
                  Title of this email
                  <input value={label} placeholder={name} maxLength={LABEL_MAX} disabled={busy} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
                  <span className="mt-1 block text-dim">Only for a special one. Readers see it in place of {name}, at the top and in the subject line.</span>
                </label>
                {unsaved && <button disabled={busy} className={SECONDARY}>{busy && doing === 'label' ? 'Saving\u2026' : 'Save the title'}</button>}
                <Note note={note} at="label" />
              </form>
            )}
          </section>
          {picker}
        </div>
        <Preview draft={draft} post={post} empty="The email will show here once its draft is made." refresh="This replaces the draft with the article and your email settings as they are now. Any changes made in Resend are lost." step={step} setStep={setStep} act={act} />
      </div>

      {readersPanel}
    </div>
  )
}
