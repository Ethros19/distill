'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { DAYS, daysLabel, hourLabel, type PaperOptions } from '@/lib/paper/options'
import { DELETE, FIELD, PRIMARY, SECONDARY, type Act } from '../act'
import { Note } from '../note'
import { Section } from '../section'
import { post, useAct } from '../use-act'

const LABEL = 'block text-xs font-medium text-dim'
const PANEL = 'space-y-4 rounded-xl border border-edge bg-panel p-5'
const TITLE = 'text-sm font-medium text-ink'
/** Monday first */
const WEEK = [1, 2, 3, 4, 5, 6, 0]

const emails = (text: string) => text.split(/[\s,;]+/).filter(Boolean)

interface Props {
  options: PaperOptions
  figures: { address: string; hasKey: boolean }
  last: { html: string; madeAt: string; subject: string } | null
  /** The states that can be shown as waiting */
  states: string[]
  zones: string[]
  yourEmail: string
  canConnect: boolean
}

function Choice({ on, onChange, disabled, children }: { on: boolean; onChange: (on: boolean) => void; disabled: boolean; children: React.ReactNode }) {
  return (
    <label className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${on ? 'border-accent bg-accent/10 font-medium text-ink' : 'border-edge text-dim hover:border-accent/40'} ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} disabled={disabled} className="sr-only" />
      {children}
    </label>
  )
}

function Options({ saved, states, zones, act }: { saved: PaperOptions; states: string[]; zones: string[]; act: Act }) {
  const [options, setOptions] = useState(saved)
  const [readers, setReaders] = useState(saved.readers.join('\n'))
  const set = (part: Partial<PaperOptions>) => setOptions({ ...options, ...part })
  const flip = <T,>(all: T[], one: T) => (all.includes(one) ? all.filter((x) => x !== one) : [...all, one])
  const next = { ...options, readers: emails(readers) }
  const changed = JSON.stringify({ ...next, days: [...next.days].sort() }) !== JSON.stringify(saved)
  const { busy } = act

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void act.run('options', { action: 'save', options: next }, next.on ? `Saved. The next one goes out at ${hourLabel(next.hour)}.` : 'Saved.')
      }}
      className={PANEL}
    >
      <label className="flex items-start gap-3">
        <input type="checkbox" checked={options.on} onChange={(e) => set({ on: e.target.checked })} disabled={busy} className="mt-0.5 h-4 w-4 accent-accent" />
        <span>
          <span className={TITLE}>Send it every paper day</span>
          <span className="block text-xs text-dim">{saved.on ? `On: ${daysLabel(saved.days)} at ${hourLabel(saved.hour)}.` : 'Off. Nobody gets it until you turn this on and save.'}</span>
        </span>
      </label>
      <label className={LABEL}>
        Name
        <input value={options.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} required className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <label className={LABEL}>
        Readers
        <textarea value={readers} onChange={(e) => setReaders(e.target.value)} rows={3} placeholder="name@company.com" className={`${FIELD} mt-1 block w-full font-normal`} />
        <span className="mt-1 block font-normal">One address on each line. It holds your team&apos;s work, so keep it to people inside your company.</span>
      </label>
      <fieldset>
        <legend className={LABEL}>Days</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {WEEK.map((d) => (
            <Choice key={d} on={options.days.includes(d)} onChange={() => set({ days: flip(options.days, d) })} disabled={busy}>
              <span aria-hidden="true">{DAYS[d].slice(0, 3)}</span>
              <span className="sr-only">{DAYS[d]}</span>
            </Choice>
          ))}
        </div>
        <p className="mt-1 text-xs text-dim">Each paper covers everything since the one before.</p>
      </fieldset>
      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
        <label className={LABEL}>
          Time
          <select value={options.hour} onChange={(e) => set({ hour: Number(e.target.value) })} className={`${FIELD} mt-1 block w-full font-normal`}>
            {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{hourLabel(hour)}</option>)}
          </select>
        </label>
        <label className={LABEL}>
          Time zone
          <select value={options.timeZone} onChange={(e) => set({ timeZone: e.target.value })} className={`${FIELD} mt-1 block w-full font-normal`}>
            {[...new Set(['UTC', options.timeZone, ...zones])].map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
          </select>
        </label>
      </div>
      {states.length > 0 && (
        <fieldset>
          <legend className={LABEL}>Show as waiting for you</legend>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {states.map((state) => <Choice key={state} on={options.waiting.includes(state)} onChange={() => set({ waiting: flip(options.waiting, state) })} disabled={busy}>{state}</Choice>)}
          </div>
          <p className="mt-1 text-xs text-dim">Work that sits in one of these states in Linear.</p>
        </fieldset>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy || !changed} className={changed ? PRIMARY : SECONDARY}>{busy && act.doing === 'options' ? 'Saving\u2026' : 'Save'}</button>
        {changed && !busy && <p className="text-xs text-dim">Not saved yet</p>}
      </div>
      <Note note={act.note} at="options" />
    </form>
  )
}

function Figures({ saved, act }: { saved: Props['figures']; act: Act }) {
  const [address, setAddress] = useState(saved.address)
  const [key, setKey] = useState('')
  const { busy } = act
  const save = async (to: string) => {
    if (await act.run('figures', { action: 'figures', address: to, ...(key ? { key } : {}) }, to ? 'Connected. The figures are in the next paper.' : 'Removed.')) {
      setKey('')
      setAddress(to)
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save(address.trim())
      }}
      className={PANEL}
    >
      <div>
        <h4 className={TITLE}>Figures from your product</h4>
        <p className="mt-0.5 text-xs text-dim">The black strip at the top: sign-ups, logins, what your AI costs. Your developer adds an address that answers with the totals. The README says how.</p>
      </div>
      <label className={LABEL}>
        Address
        <input type="url" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://app.example.com/api/daily-figures" className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <label className={LABEL}>
        Key
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={saved.hasKey ? 'Saved. Type to replace it.' : ''} className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !address.trim() || (address.trim() === saved.address && !key)} className={SECONDARY}>{busy && act.doing === 'figures' ? 'Checking\u2026' : 'Save and check'}</button>
        {saved.address && <button type="button" onClick={() => save('')} disabled={busy} className={`${DELETE} px-4 py-2`}>Remove</button>}
      </div>
      <Note note={act.note} at="figures" />
    </form>
  )
}

function SendTest({ yourEmail, act }: { yourEmail: string; act: Act }) {
  const [to, setTo] = useState(yourEmail)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void act.run('test', { action: 'test', to: emails(to) }, `Sent to ${emails(to).join(', ')}.`)
      }}
      className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
    >
      <label className={`${LABEL} min-w-48 flex-1`}>
        Send this one as a test to
        <input value={to} onChange={(e) => setTo(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <button type="submit" disabled={act.busy || !to.trim()} className={SECONDARY}>{act.busy && act.doing === 'test' ? 'Sending\u2026' : 'Send test'}</button>
    </form>
  )
}

/** The daily paper: what it is, who gets it, and the last one that was made */
export function PaperDesk({ options, figures, last, states, zones, yourEmail, canConnect }: Props) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const act = useAct((body) => post('/api/settings/paper', body), () => startRefresh(() => router.refresh()), refreshing)
  const making = act.busy && act.doing === 'make'

  return (
    <Section titleId="paper-title" title="Daily paper" help="A morning email for your own team, laid out like a newspaper: the news from your feeds, what your team finished, and what waits for you. It never goes to your readers or on your web page.">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Options key={JSON.stringify(options)} saved={options} states={states} zones={zones} act={act} />
          {canConnect && <Figures key={figures.address} saved={figures} act={act} />}
        </div>
        <section aria-label="The last paper" className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-28">
          <div className="space-y-3 border-b border-edge px-4 py-3">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
              <div className="space-y-1.5">
                <p className="text-xs text-dim">{last ? <>Made <time dateTime={last.madeAt} suppressHydrationWarning>{new Date(last.madeAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</time></> : 'No paper yet'}</p>
                <button onClick={() => act.run('make', { action: 'make' }, 'Here is today\u2019s paper. Nobody has been sent it.')} disabled={act.busy} className={last ? SECONDARY : PRIMARY}>{making ? 'Making it\u2026' : last ? 'Make a new one' : 'Make one now'}</button>
              </div>
              {last && <SendTest yourEmail={yourEmail} act={act} />}
            </div>
            {making && <p role="status" className="text-sm text-dim">Reading the articles and writing. This takes a minute or two.</p>}
            <Note note={act.note} at="make" />
            <Note note={act.note} at="test" />
          </div>
          {last ? (
            <iframe title={last.subject} sandbox="" srcDoc={last.html} className="block h-[75vh] w-full bg-[#e9e4d6] lg:h-[calc(100vh-16rem)] lg:min-h-96" />
          ) : (
            <p className="p-8 text-center text-sm text-dim">Make one to see how it looks. It is only sent when you say so.</p>
          )}
        </section>
      </div>
    </Section>
  )
}
