'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { SUBSCRIPTIONS, SUBSCRIPTION_INFO, type Subscription } from '@/lib/editions'
import { ROLES, ROLE_INFO, type Role } from '@/lib/permissions'
import { formatTimeAgo } from '../components/format-utils'

interface Person {
  id: string
  name: string
  email: string
  role: Role
  verified: boolean
  lastSignIn: Date | null
  isYou: boolean
  edition: Choice
}

type Choice = Subscription | 'off'

type Kind = Role | 'emailOnly'

const KINDS: { value: Kind; label: string; description: string }[] = [
  ...ROLES.map((value) => ({ value, ...ROLE_INFO[value] })),
  { value: 'emailOnly', label: 'Email only', description: "Gets the weekly email. Can't sign in" },
]

const setEdition = (email: string, name: string, edition: Choice) =>
  send('/api/people/weekly-email', 'PUT', { email, name, edition })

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

function EditionSelect({ label, value, disabled, onChange }: { label: string; value: Choice; disabled: boolean; onChange: (edition: Choice) => void }) {
  return (
    <select
      aria-label={`Weekly email for ${label}`}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Choice)}
      className="rounded-lg border border-edge bg-canvas px-2 py-1 text-xs text-ink disabled:opacity-50"
    >
      {SUBSCRIPTIONS.map((e) => (
        <option key={e} value={e}>Email: {SUBSCRIPTION_INFO[e].label}</option>
      ))}
      <option value="off">Email: Off</option>
    </select>
  )
}

function AddPerson() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Kind>('user')
  const [edition, setEditionChoice] = useState<Choice>('signals')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  /** People who sign in can read it all anyway; someone outside starts with the version that is safe to share */
  function chooseRole(next: Kind) {
    setRole(next)
    if ((next === 'emailOnly') !== (role === 'emailOnly')) setEditionChoice(next === 'emailOnly' ? 'newsletter' : 'signals')
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { emailed } = await send('/api/people', 'POST', { name, email: email.trim(), role, edition })
      setNotice(
        role === 'emailOnly'
          ? `Added. ${email.trim()} will get the next ${{ newsletter: 'newsletter', signals: 'Signals email', both: 'newsletter and Signals email', off: '' }[edition]}.`
          : emailed
          ? `Added. We emailed ${email.trim()} a link to sign in.`
          : `Added, but the email didn't go out. Send them this link: ${window.location.origin}/login`,
      )
      setName('')
      setEmail('')
      setRole('user')
      setEditionChoice('signals')
      router.refresh()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={add} className="space-y-4 rounded-xl border border-edge bg-panel p-6">
      <h3 className="text-sm font-medium text-ink">Add someone</h3>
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
                <input type="radio" name="role" value={r} checked={role === r} onChange={() => chooseRole(r)} className="accent-[var(--accent)]" />
                {label}
              </span>
              <span className="mt-1 block text-xs text-muted">{description}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-dim">Weekly email</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            ...SUBSCRIPTIONS.map((value) => ({ value: value as Choice, ...SUBSCRIPTION_INFO[value] })),
            ...(role === 'emailOnly' ? [] : [{ value: 'off' as Choice, label: 'None', description: 'They can turn it on later' }]),
          ].map(({ value, label, description }) => (
            <label
              key={value}
              className={`cursor-pointer rounded-lg border p-3 ${edition === value ? 'border-accent bg-accent/5' : 'border-edge hover:bg-panel-alt'}`}
            >
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                <input type="radio" name="edition" value={value} checked={edition === value} onChange={() => setEditionChoice(value)} className="accent-[var(--accent)]" />
                {label}
              </span>
              <span className="mt-1 block text-xs text-muted">{description}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
          {busy ? 'Adding\u2026' : 'Add person'}
        </button>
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
  const [error, setError] = useState('')
  const label = person.name || person.email

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      router.refresh()
    } catch (e) {
      setError(message(e))
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">
          {label}
          {person.isYou && <span className="ml-2 text-xs font-normal text-muted">You</span>}
        </p>
        <p className="truncate text-xs text-muted">
          {person.name && person.name !== person.email ? `${person.email} \u00b7 ` : ''}
          {person.lastSignIn ? `Signed in ${formatTimeAgo(person.lastSignIn)}` : person.verified ? 'Signed out' : "Hasn't signed in yet"}
        </p>
        {error && <p role="alert" className="mt-1 text-xs text-sig-high">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <EditionSelect label={label} value={person.edition} disabled={busy} onChange={(next) => run(() => setEdition(person.email, person.name, next))} />
        <select
          aria-label={`Role for ${label}`}
          value={person.role}
          disabled={busy}
          onChange={(e) => run(() => send(`/api/people/${person.id}`, 'PATCH', { role: e.target.value }))}
          className="rounded-lg border border-edge bg-canvas px-2 py-1 text-xs text-ink disabled:opacity-50"
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>{ROLE_INFO[r].label}</option>
          ))}
        </select>
        {person.isYou ? null : confirming ? (
          <>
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
          </>
        ) : (
          <button onClick={() => setConfirming(true)} aria-label={`Remove ${label}`} className="rounded-lg px-2.5 py-1 text-xs text-muted hover:text-sig-high">
            Remove
          </button>
        )}
      </div>
    </li>
  )
}

interface Reader {
  name: string
  email: string
  edition: Choice
}

function EmailOnlyRow({ name, email, edition }: Reader) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      router.refresh()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{name || email}</p>
        {name && <p className="truncate text-xs text-muted">{email}</p>}
        {error && <p role="alert" className="mt-1 text-xs text-sig-high">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <EditionSelect label={name || email} value={edition} disabled={busy} onChange={(next) => run(() => setEdition(email, name, next))} />
        <button
          onClick={() => run(() => send('/api/people/weekly-email', 'DELETE', { email }))}
          disabled={busy}
          aria-label={`Remove ${name || email}`}
          className="rounded-lg px-2.5 py-1 text-xs text-muted hover:text-sig-high disabled:opacity-50"
        >
          Remove
        </button>
      </div>
    </li>
  )
}

export function PeopleClient({ people, emailOnly }: { people: Person[]; emailOnly: Reader[] }) {
  return (
    <>
      <AddPerson />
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
          <h3 className="mb-4 text-sm font-medium text-ink">Weekly email only</h3>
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
