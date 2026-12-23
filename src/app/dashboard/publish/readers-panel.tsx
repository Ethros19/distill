import { useState } from 'react'
import type { Review } from '@/lib/newsletter'
import { CollapsibleSection } from '../sources/components/CollapsibleSection'
import { FIELD, SECONDARY, people, type Act } from './act'
import { Note } from './note'

type Reader = Review['readers'][number]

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

function AddReaders({ act }: { act: Act }) {
  const [several, setSeveral] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [email, setEmail] = useState('')
  const [list, setList] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const readers = several ? list.split(/[\s,;]+/).filter(Boolean).map((address) => ({ email: address })) : [{ email, firstName: first, lastName: last }]
    if (!(await act.run('add-reader', { action: 'add', readers }, `Added ${several ? people(readers.length) : first.trim() || email.trim()}.`))) return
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
        <button type="submit" disabled={act.busy || !(several ? list : email).trim()} className={SECONDARY}>{act.busy && act.doing === 'add-reader' ? 'Adding\u2026' : 'Add'}</button>
        <button type="button" onClick={() => setSeveral(!several)} className="text-sm text-accent hover:text-ink">
          {several ? 'Add one person' : 'Add several at once'}
        </button>
      </div>
      <Note note={act.note} at="add-reader" />
      {several && (
        <p className="text-xs text-dim">
          Up to 50 at a time, without names. For a longer list, or to include names,{' '}
          <a href="https://resend.com/audience" target="_blank" rel="noreferrer" className="text-accent hover:text-ink">import it in Resend</a>.
        </p>
      )}
    </form>
  )
}

function ReaderRow({ reader, act }: { reader: Reader; act: Act }) {
  const { email, unsubscribed } = reader
  const name = nameOf(reader)
  const at = `reader-${email}`
  const [editing, setEditing] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')

  if (editing) {
    return (
      <li className="py-3">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (await act.run(at, { action: 'rename', reader: { email, firstName: first, lastName: last } }, `Saved the name for ${email}.`)) setEditing(false)
          }}
          className="space-y-2"
        >
          <p className="truncate text-xs text-dim">{email}</p>
          <NameFields first={first} last={last} setFirst={setFirst} setLast={setLast} />
          <div className="flex gap-2">
            <button type="submit" disabled={act.busy} className={SECONDARY}>Save name</button>
            <button type="button" onClick={() => setEditing(false)} className="px-2 text-sm text-dim hover:text-ink">Cancel</button>
          </div>
          <Note note={act.note} at={at} />
        </form>
      </li>
    )
  }

  const LINK = 'py-1 text-sm text-dim disabled:opacity-50'
  return (
    <li className="space-y-2 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-ink">{name || email}</p>
          {name && <p className="truncate text-xs text-dim">{email}</p>}
          {unsubscribed && <p className="text-xs text-dim">Unsubscribed</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            onClick={() => {
              setFirst(reader.firstName)
              setLast(reader.lastName)
              setEditing(true)
            }}
            disabled={act.busy}
            aria-label={`${name ? 'Edit' : 'Add'} name for ${email}`}
            className={`${LINK} hover:text-ink`}
          >
            {name ? 'Edit' : 'Add name'}
          </button>
          <button onClick={() => act.run(at, { action: 'remove', email }, `Removed ${email}.`, 'readers')} disabled={act.busy} aria-label={`Remove ${email}`} className={`${LINK} hover:text-sig-high`}>
            Remove
          </button>
        </div>
      </div>
      <Note note={act.note} at={at} />
    </li>
  )
}

/** Who gets it. Not a weekly job, so it stays folded away until it is wanted. */
export function ReadersPanel({ review: { readers, lists, listId }, act, defaultOpen }: { review: Review; act: Act; defaultOpen: boolean }) {
  const [filter, setFilter] = useState('')
  const unsubscribed = readers.filter((r) => r.unsubscribed).length
  const search = filter.trim().toLowerCase()
  const shown = readers.filter((r) => `${nameOf(r)} ${r.email}`.toLowerCase().includes(search))
  const list = lists.find((l) => l.id === listId)?.name

  return (
    <div className="overflow-hidden rounded-xl border border-edge bg-panel">
      <CollapsibleSection
        id="readers"
        title="Readers"
        contents={list ? `Everyone on your ${list} list in Resend. Add people, or change their names.` : 'Who gets the newsletter. Add people, or choose a list you already have in Resend.'}
        health={readers.length > unsubscribed ? 'ok' : 'problem'}
        problem={readers.length > unsubscribed ? undefined : 'Nobody would get it yet'}
        amount={people(readers.length)}
        latest={unsubscribed > 0 ? `${unsubscribed} unsubscribed` : undefined}
        defaultOpen={defaultOpen}
      >
        <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="space-y-3">
            {readers.length > 10 && (
              <input aria-label="Search readers" placeholder="Search readers" value={filter} onChange={(e) => setFilter(e.target.value)} className={`${FIELD} w-full`} />
            )}
            <Note note={act.note} at="readers" />
            {readers.length === 0 ? (
              <p className="text-sm text-dim">Nobody is on the list yet.</p>
            ) : (
              <ul className="max-h-96 divide-y divide-edge overflow-y-auto pr-2">
                {shown.slice(0, 200).map((reader) => (
                  <ReaderRow key={reader.email} reader={reader} act={act} />
                ))}
              </ul>
            )}
            {shown.length > 200 && <p className="text-xs text-dim">Showing the first 200. Search to find someone else.</p>}
          </div>
          <div className="space-y-6">
            <div className="space-y-3">
              <h4 className="text-sm font-medium text-ink">Add a reader</h4>
              <AddReaders act={act} />
              <p className="text-xs text-dim">Each reader is greeted by first name. Anyone without one gets &ldquo;Hello there!&rdquo;</p>
            </div>
            <div className="space-y-2 border-t border-edge pt-5">
              <label className="block text-xs font-medium text-dim">
                List in Resend
                <select
                  value={listId ?? ''}
                  disabled={act.busy}
                  onChange={(e) => act.run('list', { action: 'list', listId: e.target.value === 'new' ? null : e.target.value }, 'List changed.')}
                  className={`${FIELD} mt-1 block w-full font-normal`}
                >
                  {!listId && <option value="" disabled>Not chosen yet</option>}
                  {!listId && <option value="new">Make a new list for this</option>}
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
              <Note note={act.note} at="list" />
              <p className="text-xs text-dim">Changes you make here or in Resend show in both places. Resend skips anyone who has unsubscribed.</p>
            </div>
          </div>
        </div>
      </CollapsibleSection>
    </div>
  )
}
