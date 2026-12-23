'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Review, StoryPictures } from '@/lib/newsletter'
import { TAKE_MAX } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import { Avatar, HeadshotButtons } from '../components/headshot'
import { PicturesPanel } from './pictures-panel'

const FIELD = 'rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

type Reader = Review['readers'][number]
type Run = (body: object, done: string) => Promise<boolean>

const nameOf = (r: Reader) => [r.firstName, r.lastName].filter(Boolean).join(' ')

function NameFields({ first, last, setFirst, setLast }: { first: string; last: string; setFirst: (v: string) => void; setLast: (v: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="block text-xs font-medium text-dim">
        First name
        <input value={first} onChange={(e) => setFirst(e.target.value)} maxLength={100} className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <label className="block text-xs font-medium text-dim">
        Last name
        <input value={last} onChange={(e) => setLast(e.target.value)} maxLength={100} className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
    </div>
  )
}

function AddReaders({ busy, run }: { busy: boolean; run: Run }) {
  const [several, setSeveral] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [email, setEmail] = useState('')
  const [list, setList] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const readers = several ? list.split(/[\s,;]+/).filter(Boolean).map((address) => ({ email: address })) : [{ email, firstName: first, lastName: last }]
    if (!(await run({ action: 'add', readers }, `Added ${several ? people(readers.length) : first.trim() || email.trim()}.`))) return
    setFirst('')
    setLast('')
    setEmail('')
    setList('')
  }

  return (
    <form onSubmit={add} className="space-y-3">
      {several ? (
        <label className="block text-xs font-medium text-dim">
          Email addresses
          <textarea
            rows={3}
            value={list}
            onChange={(e) => setList(e.target.value)}
            placeholder="name@company.com, other@company.com"
            className={`${FIELD} mt-1 block w-full font-normal`}
          />
        </label>
      ) : (
        <>
          <NameFields first={first} last={last} setFirst={setFirst} setLast={setLast} />
          <label className="block text-xs font-medium text-dim">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
          </label>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || !(several ? list : email).trim()} className={SECONDARY}>Add</button>
        <button type="button" onClick={() => setSeveral(!several)} className="text-sm text-accent hover:text-ink">
          {several ? 'Add one person' : 'Add several at once'}
        </button>
      </div>
      {several && (
        <p className="text-xs text-muted">
          Up to 50 at a time, without names. For a longer list, or to include names,{' '}
          <a href="https://resend.com/audience" target="_blank" rel="noreferrer" className="text-accent hover:text-ink">import it in Resend</a>.
        </p>
      )}
    </form>
  )
}

function ReaderRow({ reader, busy, run }: { reader: Reader; busy: boolean; run: Run }) {
  const { email, unsubscribed } = reader
  const name = nameOf(reader)
  const [editing, setEditing] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')

  if (editing) {
    return (
      <li className="py-3">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (await run({ action: 'rename', reader: { email, firstName: first, lastName: last } }, `Saved the name for ${email}.`)) setEditing(false)
          }}
          className="space-y-2"
        >
          <p className="truncate text-xs text-muted">{email}</p>
          <NameFields first={first} last={last} setFirst={setFirst} setLast={setLast} />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={SECONDARY}>Save name</button>
            <button type="button" onClick={() => setEditing(false)} className="px-2 text-sm text-dim hover:text-ink">Cancel</button>
          </div>
        </form>
      </li>
    )
  }

  const LINK = 'py-1 text-xs text-muted disabled:opacity-50'
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-sm text-ink">{name || email}</p>
        {name && <p className="truncate text-xs text-muted">{email}</p>}
        {unsubscribed && <p className="text-xs text-muted">Unsubscribed</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <button
          onClick={() => {
            setFirst(reader.firstName)
            setLast(reader.lastName)
            setEditing(true)
          }}
          disabled={busy}
          aria-label={`${name ? 'Edit' : 'Add'} name for ${email}`}
          className={`${LINK} hover:text-ink`}
        >
          {name ? 'Edit' : 'Add name'}
        </button>
        <button onClick={() => run({ action: 'remove', email }, `Removed ${email}.`)} disabled={busy} aria-label={`Remove ${email}`} className={`${LINK} hover:text-sig-high`}>
          Remove
        </button>
      </div>
    </li>
  )
}

/** The author's own words, added to the draft */
function Take({ saved, take, setTake, by, setBy, name, setName, people, pageAuthor, former, changed, stale, busy, run }: {
  saved: string
  take: string
  setTake: (v: string) => void
  /** '' for the author named on the web page */
  by: string
  setBy: (id: string) => void
  name: string
  setName: (v: string) => void
  people: Person[]
  pageAuthor: string
  /** Who it is from, when they no longer have access */
  former: { id: string; name: string } | null
  changed: boolean
  /** Their photo changed after the draft was made */
  stale: boolean
  busy: boolean
  run: Run
}) {
  const person = people.find((p) => p.id === by)
  const nameless = person !== undefined && !person.name
  return (
    <section className="space-y-3 rounded-xl border border-edge bg-panel p-5">
      <div>
        <h4 className="text-sm font-medium text-ink">Personal take</h4>
        <p id="take-help" className="mt-1 text-sm text-dim">Two or three sentences in their own words: what they make of this week. It goes under the opening. Leave it empty to go without.</p>
      </div>
      <label className="block text-xs font-medium text-dim">
        Who is it from?
        <select value={by} disabled={busy} onChange={(e) => setBy(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}
          {former && <option value={former.id}>{former.name} (no longer in Distill)</option>}
          <option value="">{pageAuthor ? `${pageAuthor} (as on the web page)` : 'The company'}</option>
        </select>
      </label>
      {person && (
        <div className="flex items-center gap-3">
          <Avatar photo={person.photo} name={person.name || person.email} className="h-14 w-14 text-lg" />
          <HeadshotButtons
            photo={person.photo}
            disabled={busy}
            save={async (photo) => {
              await run({ action: 'headshot', id: person.id, photo }, photo ? 'Photo saved.' : 'Photo removed.')
            }}
          />
        </div>
      )}
      {nameless && (
        <label className="block text-xs font-medium text-dim">
          Name readers see
          <input value={name} maxLength={100} disabled={busy} onChange={(e) => setName(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
        </label>
      )}
      <textarea aria-label="Personal take" aria-describedby="take-help" rows={5} maxLength={TAKE_MAX} value={take} onChange={(e) => setTake(e.target.value)} disabled={busy} className={`${FIELD} block w-full`} />
      {(changed || stale) && (
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => run({ action: 'take', take, by: by ? { id: by, name } : null }, take.trim() ? 'The take is in the draft.' : 'The take is out of the draft.')} disabled={busy || (nameless && !name.trim() && !!take.trim())} className={PRIMARY}>{busy ? 'Saving\u2026' : 'Save to the draft'}</button>
          <p className="text-xs text-muted">{stale && !changed ? "The draft doesn't have the newest photo yet. " : ''}This also replaces any changes made in Resend.</p>
        </div>
      )}
      {!changed && !saved && by && take === '' && <p className="text-xs text-muted">Their name and photo show once there is something here.</p>}
    </section>
  )
}

export function NewsletterReview({ review, pictures, people: team, you, pageAuthor }: { review: Review; pictures: StoryPictures | null; people: Person[]; you: string; pageAuthor: string }) {
  const savedTake = review.draft?.take ?? ''
  const savedBy = review.draft?.takeBy ?? null
  // A new one is from whoever is writing it, until they say otherwise
  const [by, setBy] = useState(savedBy?.id ?? (savedTake ? '' : you))
  const [name, setName] = useState('')
  const [take, setTake] = useState(savedTake)
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [working, setWorking] = useState(false)
  const [step, setStep] = useState<'send' | 'schedule' | 'refresh' | null>(null)
  const [at, setAt] = useState('')
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = working || refreshing
  const { draft, lists, listId } = review
  const readers = review.readers.filter((r) => !r.unsubscribed).length
  const unsubscribed = review.readers.length - readers
  const waiting = draft?.status === 'draft'
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const photo = team.find((p) => p.id === savedBy?.id)?.photo ?? null
  const takeStale = Boolean(savedTake && savedBy && draft?.html && team.some((p) => p.id === savedBy.id)) && (draft?.html?.match(/\/headshot\/([0-9a-f]{32})/)?.[1] ?? null) !== photo
  const canSend = waiting && !takeUnsaved && draft.html !== null && draft.ownList && readers > 0

  async function run(body: object, done: string): Promise<boolean> {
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
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
      return false
    } finally {
      setWorking(false)
    }
  }

  const search = filter.trim().toLowerCase()
  const shown = review.readers.filter((r) => `${nameOf(r)} ${r.email}`.toLowerCase().includes(search))

  const makeDraft = () => run({ action: 'draft' }, 'The draft is ready to review.')

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-xl border border-sig-high/30 bg-sig-high/10 px-4 py-3 text-sm text-sig-high">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm text-ink">{notice}</p>}
        <section className="space-y-4 rounded-xl border border-edge bg-panel p-5">
          {!draft && (
            <>
              <h4 className="text-sm font-medium text-ink">No draft yet</h4>
              <p className="text-sm text-dim">The next weekly synthesis makes one. You can also make one now from the latest news.</p>
              <button onClick={makeDraft} disabled={busy} className={PRIMARY}>{busy ? 'Working\u2026' : 'Create draft'}</button>
            </>
          )}

          {waiting && (
            <>
              <h4 className="text-sm font-medium text-ink">Waiting for your review</h4>
              <p className="text-sm text-dim">
                It would go to {people(readers)}{unsubscribed > 0 ? `. ${people(unsubscribed)} on the list unsubscribed and won't get it` : ''}.
              </p>
              {!draft.ownList && <p className="text-sm text-sig-high">In Resend, this draft is set to go to a different list. Choose the list below again to fix that.</p>}
              {draft.html === null && <p className="text-sm text-dim">Its content can&apos;t be shown here. Open it in Resend to read and send it.</p>}

              {takeUnsaved && <p className="text-sm text-ink">Save the personal take below before you send.</p>}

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
                    <button onClick={() => run({ action: 'send', version: draft.version }, 'Sent.')} disabled={busy || !canSend} className={PRIMARY}>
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
                      disabled={busy || !at || !canSend}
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
              <h4 className="text-sm font-medium text-ink">
                {draft.status === 'scheduled' ? 'Scheduled' : draft.status === 'canceled' ? 'Cancelled' : draft.status === 'queued' ? 'Sending' : 'Sent'}
              </h4>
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
        </section>

        {waiting && <Take saved={savedTake} take={take} setTake={setTake} by={by} setBy={(id) => { setBy(id); setName('') }} name={name} setName={setName} people={team} pageAuthor={pageAuthor} former={savedBy && !team.some((p) => p.id === savedBy.id) ? savedBy : null} changed={takeUnsaved} stale={takeStale} busy={busy} run={run} />}
        {pictures && <PicturesPanel pictures={pictures} busy={busy} run={run} onUpdate={() => setStep('refresh')} asking={step === 'refresh'} />}

        <section className="space-y-3 rounded-xl border border-edge bg-panel p-5">
          <h4 className="text-sm font-medium text-ink">Readers{review.readers.length > 0 ? ` (${review.readers.length})` : ''}</h4>
          <AddReaders busy={busy} run={run} />
          {review.readers.length > 10 && (
            <input aria-label="Search readers" placeholder="Search readers" value={filter} onChange={(e) => setFilter(e.target.value)} className={`${FIELD} w-full`} />
          )}
          {review.readers.length === 0 ? (
            <p className="text-sm text-dim">Nobody is on the list yet.</p>
          ) : (
            <ul className="max-h-80 divide-y divide-edge-dim overflow-y-auto">
              {shown.slice(0, 200).map((reader) => (
                <ReaderRow key={reader.email} reader={reader} busy={busy} run={run} />
              ))}
            </ul>
          )}
          {shown.length > 200 && <p className="text-xs text-muted">Showing the first 200. Search to find someone else.</p>}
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
          <p className="text-xs text-muted">Everyone on this list gets the newsletter. Changes you make here or in Resend show in both places, and Resend skips anyone who has unsubscribed.</p>
        </section>
      </div>

      <div className="overflow-hidden rounded-xl border border-edge bg-panel">
        <div className="border-b border-edge px-4 py-3">
          <p className="text-sm font-medium text-ink">{draft?.subject || 'Preview'}</p>
          {draft && <p className="text-xs text-muted">From {draft.from}</p>}
          {draft?.html && <p className="mt-1 text-xs text-muted">Each reader is greeted by first name. Anyone without one gets &ldquo;Hello there!&rdquo;</p>}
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
