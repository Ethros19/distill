'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ROLES, ROLE_INFO, type Role } from '@/lib/permissions'
import { formatTimeAgo } from '../components/format-utils'
import { Avatar, HeadshotButtons } from '../components/headshot'

interface Person {
  id: string
  name: string
  email: string
  photo: string | null
  role: Role
  verified: boolean
  lastSignIn: Date | null
  isYou: boolean
  signals: boolean
}

type Kind = Role | 'emailOnly'

const KINDS: { value: Kind; label: string; description: string }[] = [
  ...ROLES.map((value) => ({ value, ...ROLE_INFO[value] })),
  { value: 'emailOnly', label: 'Email only', description: "Gets the Signals email. Can't sign in" },
]

const setSignals = (email: string, name: string, signals: boolean) =>
  send('/api/people/weekly-email', 'PUT', { email, name, signals })

const FIELD =
  'w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.')
  return data
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

/** The same columns in every row, so the controls line up even where one is missing */
const CONTROLS = 'grid w-full shrink-0 grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 sm:w-auto sm:grid-cols-[6.5rem_8.5rem_3.5rem]'
const REMOVE = 'col-start-3 py-1 text-right text-xs text-muted hover:text-sig-high disabled:opacity-50'

function SignalsSwitch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled: boolean; onChange: (on: boolean) => Promise<boolean> }) {
  // Shows the choice at once: the page itself takes a moment to catch up
  const [shown, setShown] = useState(on)

  async function change(next: boolean) {
    setShown(next)
    if (!(await onChange(next))) setShown(!next)
  }

  return (
    <label className="flex items-center gap-1.5 text-xs text-dim">
      <input
        type="checkbox"
        aria-label={`Signals email for ${label}`}
        checked={shown}
        disabled={disabled}
        onChange={(e) => void change(e.target.checked)}
        className="accent-[var(--accent)]"
      />
      Signals email
    </label>
  )
}

function AddUser() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Kind>('user')
  const [signals, setSignalsOn] = useState(true)
  const [newsletter, setNewsletter] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { emailed, newsletterError } = await send('/api/people', 'POST', { name, email: email.trim(), role, signals, newsletter })
      if (newsletterError) setError(`They were added here, but not to the newsletter. ${newsletterError}`)
      setNotice(
        role === 'emailOnly'
          ? `Added. ${email.trim()} will get the next Signals email.${emailed ? " We've told them it's coming." : " The email telling them so didn't go out."}`
          : emailed
          ? `Added. We emailed ${email.trim()} an invite with a link to sign in and what their role can do.`
          : `Added, but the email didn't go out. Send them this link: ${window.location.origin}/login`,
      )
      setName('')
      setEmail('')
      setRole('user')
      setSignalsOn(true)
      setNewsletter(false)
      router.refresh()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={add} className="space-y-4 rounded-xl border border-edge bg-panel p-6">
      <h3 className="text-sm font-medium text-ink">Add a user</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="person-name" className="mb-1 block text-xs font-medium text-dim">Name</label>
          <input id="person-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className={FIELD} />
        </div>
        <div>
          <label htmlFor="person-email" className="mb-1 block text-xs font-medium text-dim">Work email</label>
          <input id="person-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD} />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-dim">Role</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map(({ value: r, label, description }) => (
            <label
              key={r}
              className={`cursor-pointer rounded-lg border p-3 ${role === r ? 'border-accent bg-accent/5' : 'border-edge hover:bg-panel-alt'}`}
            >
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="accent-[var(--accent)]" />
                {label}
              </span>
              <span className="mt-1 block text-xs text-muted">{description}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-medium text-dim">Weekly emails</legend>
        {role !== 'emailOnly' && (
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={signals} onChange={(e) => setSignalsOn(e.target.checked)} className="accent-[var(--accent)]" />
            Send them the Signals email
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={newsletter} onChange={(e) => setNewsletter(e.target.checked)} className="accent-[var(--accent)]" />
          Also add them to the newsletter
        </label>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {busy ? 'Adding\u2026' : 'Add user'}
        </button>
        {!error && !notice && <span className="text-xs text-dim">They get an email with what to do first.</span>}
        {error && <span role="alert" className="text-xs text-sig-high">{error}</span>}
        {notice && <span role="status" className="text-xs text-dim">{notice}</span>}
      </div>
    </form>
  )
}

function PersonRow({ person }: { person: Person }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // The name being typed, or null when it isn't being changed
  const [newName, setNewName] = useState<string | null>(null)
  const [error, setError] = useState('')
  const label = person.name || person.email
  // Someone added without a name has their address as one
  const named = person.name !== '' && !person.name.includes('@')

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await action()
      router.refresh()
      return true
    } catch (e) {
      setError(message(e))
      setConfirming(false)
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar photo={person.photo} name={label} className="h-12 w-12 text-base" />
        <div className="min-w-0">
          {newName === null ? (
            <p className="truncate text-sm font-medium text-ink">
              {label}
              {person.isYou && <span className="ml-2 text-xs font-normal text-muted">You</span>}
            </p>
          ) : (
            <form
              className="mb-1 flex flex-wrap items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                if (await run(() => send(`/api/people/${person.id}`, 'PATCH', { name: newName }))) setNewName(null)
              }}
            >
              <input
                autoFocus
                required
                aria-label={`Name for ${person.email}`}
                placeholder="First and last name"
                value={newName}
                maxLength={100}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNewName(null)}
                className="w-48 rounded-lg border border-edge bg-canvas px-2 py-1 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
              <button type="submit" disabled={busy || !newName.trim()} className="rounded-lg bg-accent px-2.5 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50">
                {busy ? 'Saving\u2026' : 'Save'}
              </button>
              <button type="button" disabled={busy} onClick={() => setNewName(null)} className="rounded-lg border border-edge px-2.5 py-1 text-xs text-dim hover:bg-panel-alt">
                Cancel
              </button>
            </form>
          )}
          <p className="truncate text-xs text-muted">
            {named || newName !== null ? `${person.email} \u00b7 ` : ''}
            {person.lastSignIn ? `Signed in ${formatTimeAgo(person.lastSignIn)}` : person.verified ? 'Signed out' : "Hasn't signed in yet"}
          </p>
          <div className="flex flex-wrap items-start gap-x-4">
            {newName === null && (
              <button
                type="button"
                aria-label={`${named ? 'Edit' : 'Add a'} name for ${label}`}
                disabled={busy}
                onClick={() => { setError(''); setNewName(named ? person.name : '') }}
                className="py-1 text-xs text-accent hover:text-ink disabled:opacity-50"
              >
                {named ? 'Edit name' : 'Add a name'}
              </button>
            )}
            <HeadshotButtons
              photo={person.photo}
              person={label}
              disabled={busy}
              save={async (photo) => {
                await send(`/api/people/${person.id}/photo`, 'PUT', { photo })
                router.refresh()
              }}
            />
          </div>
          {error && <p role="alert" className="mt-1 text-xs text-sig-high">{error}</p>}
        </div>
      </div>
      {confirming ? (
        <div className="flex shrink-0 items-center gap-3">
          <button
            disabled={busy}
            onClick={() => run(() => send(`/api/people/${person.id}`, 'DELETE'))}
            className="rounded-lg bg-sig-high/10 px-2.5 py-1 text-xs font-medium text-sig-high hover:opacity-80 disabled:opacity-50"
          >
            {busy ? 'Removing\u2026' : 'Remove access'}
          </button>
          <button onClick={() => setConfirming(false)} className="rounded-lg border border-edge px-2.5 py-1 text-xs text-dim hover:bg-panel-alt">
            Cancel
          </button>
        </div>
      ) : (
        <div className={CONTROLS}>
          <SignalsSwitch label={label} on={person.signals} disabled={busy} onChange={(next) => run(() => setSignals(person.email, person.name, next))} />
          <select
            aria-label={`Role for ${label}`}
            value={person.role}
            disabled={busy}
            onChange={(e) => run(() => send(`/api/people/${person.id}`, 'PATCH', { role: e.target.value }))}
            className="w-full rounded-lg border border-edge bg-canvas px-2 py-1 text-xs text-ink disabled:opacity-50"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_INFO[r].label}</option>
            ))}
          </select>
          {!person.isYou && (
            <button onClick={() => setConfirming(true)} disabled={busy} aria-label={`Remove ${label}`} className={REMOVE}>
              Remove
            </button>
          )}
        </div>
      )}
    </li>
  )
}

interface Reader {
  name: string
  email: string
  signals: boolean
}

function EmailOnlyRow({ name, email, signals }: Reader) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await action()
      router.refresh()
      return true
    } catch (e) {
      setError(message(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{name || email}</p>
        {name && <p className="truncate text-xs text-muted">{email}</p>}
        {error && <p role="alert" className="mt-1 text-xs text-sig-high">{error}</p>}
      </div>
      <div className={CONTROLS}>
        <SignalsSwitch label={name || email} on={signals} disabled={busy} onChange={(next) => run(() => setSignals(email, name, next))} />
        <button
          onClick={() => run(() => send('/api/people/weekly-email', 'DELETE', { email }))}
          disabled={busy}
          aria-label={`Remove ${name || email}`}
          className={REMOVE}
        >
          Remove
        </button>
      </div>
    </li>
  )
}

export function UsersClient({ people, emailOnly }: { people: Person[]; emailOnly: Reader[] }) {
  return (
    <>
      <AddUser />
      <section className="rounded-xl border border-edge bg-panel p-6">
        <h3 className="mb-4 text-sm font-medium text-ink">Can sign in</h3>
        <ul className="divide-y divide-edge-dim">
          {people.map((p) => (
            <PersonRow key={p.id} person={p} />
          ))}
        </ul>
      </section>
      {emailOnly.length > 0 && (
        <section className="rounded-xl border border-edge bg-panel p-6">
          <h3 className="mb-4 text-sm font-medium text-ink">Signals email only</h3>
          <ul className="divide-y divide-edge-dim">
            {emailOnly.map((p) => (
              <EmailOnlyRow key={p.email} {...p} />
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
