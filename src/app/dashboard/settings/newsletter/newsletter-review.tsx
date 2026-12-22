'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Review } from '@/lib/newsletter'

const FIELD = 'rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function NewsletterReview({ review, isAccountAdmin }: { review: Review; isAccountAdmin: boolean }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [working, setWorking] = useState(false)
  const [step, setStep] = useState<'send' | 'schedule' | 'refresh' | null>(null)
  const [at, setAt] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = working || refreshing
  const { draft, readers, unsubscribed, lists, listId } = review
  const waiting = draft?.status === 'draft'
  const canSend = waiting && draft.html !== null && draft.ownList && readers > 0

  async function run(body: object, done: string) {
    setWorking(true)
    setError('')
    setNotice('')
    try {
      const res = await fetch('/api/settings/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
      setNotice(done)
      setStep(null)
      startRefresh(() => router.refresh())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setWorking(false)
    }
  }

  const makeDraft = () => run({ action: 'draft' }, 'The draft is ready to review.')

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="space-y-4 rounded-xl border border-edge bg-panel p-5">
          {!draft && (
            <>
              <h3 className="text-sm font-medium text-ink">No draft yet</h3>
              <p className="text-sm text-dim">The next weekly synthesis makes one. You can also make one now from the latest news.</p>
              <button onClick={makeDraft} disabled={busy} className={PRIMARY}>{busy ? 'Working\u2026' : 'Create draft'}</button>
            </>
          )}

          {waiting && (
            <>
              <h3 className="text-sm font-medium text-ink">Waiting for your review</h3>
              <p className="text-sm text-dim">
                It would go to {people(readers)}{unsubscribed > 0 ? `. ${people(unsubscribed)} on the list unsubscribed and won't get it` : ''}.
              </p>
              {!draft.ownList && <p className="text-sm text-sig-high">In Resend, this draft is set to go to a different list. Choose the list below again to fix that.</p>}
              {draft.html === null && <p className="text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}

              {step === null && (
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setStep('send')} disabled={!canSend || busy} className={PRIMARY}>Send now</button>
                  <button onClick={() => setStep('schedule')} disabled={!canSend || busy} className={SECONDARY}>Schedule</button>
                </div>
              )}
              {step === 'send' && (
                <div className="space-y-3 rounded-lg bg-panel-alt p-4">
                  <p className="text-sm text-ink">Send this newsletter to {people(readers)} now? You can&apos;t undo it.</p>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => run({ action: 'send', version: draft.version }, 'Sent.')} disabled={busy} className={PRIMARY}>
                      {busy ? 'Sending\u2026' : `Send to ${people(readers)}`}
                    </button>
                    <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
                  </div>
                </div>
              )}
              {step === 'schedule' && (
                <div className="space-y-3 rounded-lg bg-panel-alt p-4">
                  <label className="block text-sm text-ink">
                    Send at
                    <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => run({ action: 'send', version: draft.version, at: new Date(at).toISOString() }, 'Scheduled.')}
                      disabled={busy || !at}
                      className={PRIMARY}
                    >
                      {busy ? 'Scheduling\u2026' : `Schedule for ${people(readers)}`}
                    </button>
                    <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
                  </div>
                </div>
              )}

              <div className="space-y-3 border-t border-edge-dim pt-4">
                {step === 'refresh' ? (
                  <>
                    <p className="text-sm text-ink">This replaces the draft with the latest news and email settings. Any changes made in Resend are lost.</p>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={makeDraft} disabled={busy} className={PRIMARY}>{busy ? 'Working\u2026' : 'Replace draft'}</button>
                      <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
                    </div>
                  </>
                ) : (
                  <button onClick={() => setStep('refresh')} disabled={busy} className="text-sm text-accent hover:text-ink disabled:opacity-50">Update with my latest email settings</button>
                )}
              </div>
            </>
          )}

          {draft && !waiting && (
            <>
              <h3 className="text-sm font-medium text-ink">
                {draft.status === 'scheduled' ? 'Scheduled' : draft.status === 'canceled' ? 'Cancelled' : draft.status === 'queued' ? 'Sending' : 'Sent'}
              </h3>
              <p className="text-sm text-dim" suppressHydrationWarning>
                {draft.status === 'scheduled' && draft.scheduledAt ? `Goes out ${when(draft.scheduledAt)}. To stop it, open it in Resend. ` : ''}
                {draft.sentAt ? `Went out ${when(draft.sentAt)}. ` : ''}
                The next weekly synthesis makes a new draft.
              </p>
            </>
          )}
          {draft && (
            <a href={`https://resend.com/broadcasts/${draft.id}`} target="_blank" rel="noreferrer" className="block text-sm text-accent hover:text-ink">
              {waiting ? 'Edit in Resend' : 'Open in Resend'}
            </a>
          )}
          {error && <p role="alert" className="text-sm text-sig-high">{error}</p>}
          {notice && <p role="status" className="text-sm text-sig-low">{notice}</p>}
        </section>

        <section className="space-y-3 rounded-xl border border-edge bg-panel p-5">
          <h3 className="text-sm font-medium text-ink">Who gets it</h3>
          <p className="text-sm text-dim">
            Anyone set to Newsletter or Both on the {isAccountAdmin ? <Link href="/dashboard/people" className="text-accent hover:text-ink">People page</Link> : 'People page'}, and anyone you add to this list in Resend.
          </p>
          <label className="block text-xs font-medium text-dim">
            List in Resend
            <select
              value={listId ?? ''}
              disabled={busy}
              onChange={(e) => run({ action: 'list', listId: e.target.value === 'new' ? null : e.target.value }, 'List changed.')}
              className={`${FIELD} mt-1 block w-full font-normal`}
            >
              {!listId && <option value="" disabled>Not chosen yet</option>}
              {!listId && <option value="new">Make a new list for this</option>}
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-muted">Use a list that is only for this newsletter. Everyone on it gets the newsletter, and Distill takes people off it when you turn their newsletter off.</p>
        </section>
      </div>

      <div className="overflow-hidden rounded-xl border border-edge bg-panel">
        <div className="border-b border-edge px-4 py-3">
          <p className="text-sm font-medium text-ink">{draft?.subject || 'Preview'}</p>
          {draft && <p className="text-xs text-muted">From {draft.from}</p>}
        </div>
        {draft?.html ? (
          <iframe title="Newsletter preview" sandbox="" srcDoc={draft.html} className="block h-[75vh] w-full bg-white" />
        ) : (
          <p className="p-8 text-center text-sm text-muted">{draft ? 'Open it in Resend to read it.' : 'Your draft will show here.'}</p>
        )}
      </div>
    </div>
  )
}
