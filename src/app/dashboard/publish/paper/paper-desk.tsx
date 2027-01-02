'use client'

import type { Editor } from '@tiptap/react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { DAYS, daysLabel, hourLabel, type PaperOptions } from '@/lib/paper/options'
import { RichTextTools } from '../../components/rich-text-editor'
import { DELETE, FIELD, PRIMARY, SECONDARY, people, type Act } from '../act'
import { Ask } from '../ask'
import { Note } from '../note'
import { Section } from '../section'
import { SentAt } from '../sent/sent-at'
import { post, useAct } from '../use-act'
import { useKept } from '../use-kept'
import { EditPanel, NEW, blank, isChanged, withEdit, type Edit } from './edit-article'
import { EditInPage } from './edit-in-page'
import { useFullWindow } from './full-window'
import { ProofPage, type Proof } from './proof'
import { RunningOrder } from './running-order'

const LABEL = 'block text-xs font-medium text-dim'
const PANEL = 'space-y-4 rounded-xl border border-edge bg-panel p-5'
const TITLE = 'text-sm font-medium text-ink'
/** Monday first */
const WEEK = [1, 2, 3, 4, 5, 6, 0]

/** Linear isn't asked more often than this */
const CHECK_AGAIN = 15_000

const emails = (text: string) => text.split(/[\s,;]+/).filter(Boolean)

interface Props {
  options: PaperOptions
  figures: { address: string; hasKey: boolean }
  proof: Proof | null
  /** The company's short name */
  company: string
  /** The states that can be shown as waiting */
  states: string[]
  zones: string[]
  /** Who can review it */
  admins: string[]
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

/** When the paper is made, on a clock there */
const madeAround = (timeZone: string) => new Date(`${new Date().toISOString().slice(0, 10)}T05:00:00Z`).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).replace(':00', '')

/** waits: a paper is waiting to be sent by hand */
function Options({ saved, waits, states, zones, admins, yourEmail, act }: { saved: PaperOptions; waits: boolean; states: string[]; zones: string[]; admins: string[]; yourEmail: string; act: Act }) {
  const [options, setOptions] = useState(saved)
  const [readers, setReaders] = useState(saved.readers.join('\n'))
  const set = (part: Partial<PaperOptions>) => setOptions({ ...options, ...part })
  const flip = <T,>(all: T[], one: T) => (all.includes(one) ? all.filter((x) => x !== one) : [...all, one])
  const [reviewed, setReviewed] = useState(Boolean(saved.reviewer))
  const next = { ...options, readers: emails(readers), reviewer: reviewed ? options.reviewer : '' }
  const changed = JSON.stringify({ ...next, days: [...next.days].sort() }) !== JSON.stringify(saved)
  const { busy } = act

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void act.run('options', { action: 'save', options: next }, !next.on ? 'Saved.' : next.reviewer ? `Saved. Each paper now waits until someone sends it.` : `Saved. The next one goes out at ${hourLabel(next.hour)}.${waits ? ' The one that waits is still yours to send.' : ''}`)
      }}
      className={PANEL}
    >
      <label className="flex items-start gap-3">
        <input type="checkbox" checked={options.on} onChange={(e) => set({ on: e.target.checked })} disabled={busy} className="mt-0.5 h-4 w-4 shrink-0 accent-accent" />
        <span>
          <span className={TITLE}>Send it every paper day</span>
          <span className="block text-xs text-dim">{saved.on ? `On: ${daysLabel(saved.days)} at ${hourLabel(saved.hour)}${saved.reviewer ? ', once someone has sent it' : ''}.` : 'Off. Nobody gets it until you turn this on and save.'}</span>
        </span>
      </label>
      <div>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={reviewed}
            onChange={(e) => {
              setReviewed(e.target.checked)
              if (e.target.checked && !options.reviewer) set({ reviewer: yourEmail })
            }}
            disabled={busy}
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
          />
          <span>
            <span className={TITLE}>Review it before it goes out</span>
            <span className="block text-xs text-dim">It is made at about {madeAround(options.timeZone)}. Its reviewer gets an email then, and nobody else gets the paper until an admin sends it from this page.</span>
          </span>
        </label>
        {reviewed && (
          <label className={`${LABEL} mt-3 pl-7`}>
            Reviewer
            <select value={options.reviewer} onChange={(e) => set({ reviewer: e.target.value })} className={`${FIELD} mt-1 block w-full font-normal`}>
              {[...new Set([options.reviewer, ...admins])].map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <span className="mt-1 block font-normal">If nobody sends it, the next paper covers that day too.</span>
          </label>
        )}
      </div>
      <label className={LABEL}>
        Name
        <input value={options.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} required className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <label className={LABEL}>
        Readers
        <textarea value={readers} onChange={(e) => setReaders(e.target.value)} rows={3} placeholder="name@company.com" className={`${FIELD} mt-1 block w-full font-normal`} />
        <span className="mt-1 block font-normal">One address on each line. It holds your team&apos;s work and what customers told you, so keep it to people inside your company.</span>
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

type Step = 'send' | 'test' | 'make'

/** What can be done with the paper, each with its own last question */
function Steps({ proof, unsaved, options, yourEmail, act }: { proof: Proof | null; unsaved: string[]; options: PaperOptions; yourEmail: string; act: Act }) {
  const [step, setStep] = useState<Step | null>(null)
  const [to, setTo] = useState(yourEmail)
  /** Looked at when the question is asked */
  const [early, setEarly] = useState(false)
  const { busy, doing } = act
  const making = busy && doing === 'make'
  const readers = proof?.to.length ?? 0
  const canSend = proof !== null && (Boolean(proof.sentAt) || !proof.gone) && readers > 0
  const notIn = unsaved.length > 0 && <strong className="mb-2 block font-medium">What you changed in {unsaved.join(' and ')} isn&apos;t saved, so it is not in the paper.</strong>
  const cancel = <button type="button" onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
  const run = async (at: Step, body: object, done: string) => {
    if (await act.run(at, body, done)) setStep(null)
  }
  const make = () => run('make', { action: 'make', version: proof?.version ?? null }, 'Here is the new paper. Nobody has been sent it.')

  if (making) return <p role="status" className="text-sm text-dim">Reading the articles and writing. This takes a minute or two.</p>
  return (
    <>
      {step === null && (
        <div className="flex flex-wrap gap-2">
          {canSend && (
            <button
              type="button"
              onClick={() => {
                setEarly(new Date(proof.arrives) > new Date())
                setStep('send')
              }}
              disabled={busy}
              className={PRIMARY}
            >
              Send to {people(readers)}
            </button>
          )}
          {proof && <button type="button" onClick={() => setStep('test')} disabled={busy} className={SECONDARY}>Send a test</button>}
          {/* Only asks when there is work to lose */}
          <button type="button" onClick={() => ((proof?.by && !proof.sentAt) || unsaved.length > 0 ? setStep('make') : make())} disabled={busy} className={proof ? SECONDARY : PRIMARY}>{proof ? 'Make a new one' : 'Make one now'}</button>
        </div>
      )}
      {step === 'send' && proof && (
        <Ask question={<>{notIn}Send this paper to {proof.to.join(', ')}? It arrives {early ? `at ${hourLabel(options.hour)}` : 'right away'}. You can&apos;t undo it.</>}>
          <button type="button" onClick={() => run('send', { action: 'send', version: proof.version, to: proof.to }, early ? `Sent. It arrives at ${hourLabel(options.hour)}.` : 'Sent.')} disabled={busy} className={PRIMARY}>{busy && doing === 'send' ? 'Sending\u2026' : `Send to ${people(readers)}`}</button>
          {cancel}
        </Ask>
      )}
      {step === 'make' && (
        <Ask question="Make a new paper? The changes to this one are lost.">
          <button type="button" onClick={make} disabled={busy} className={PRIMARY}>Make a new one</button>
          {cancel}
        </Ask>
      )}
      {step === 'test' && (
        <Ask
          question={
            <label className="block">
              {notIn}
              Send a test to
              <input value={to} onChange={(e) => setTo(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
              <span className="mt-1 block text-xs text-dim">Only these addresses get it. Separate them with commas.</span>
            </label>
          }
        >
          <button type="button" onClick={() => run('test', { action: 'test', to: emails(to) }, `Test sent to ${emails(to).join(', ')}.`)} disabled={busy || !to.trim()} className={PRIMARY}>{busy && doing === 'test' ? 'Sending\u2026' : 'Send test'}</button>
          {cancel}
        </Ask>
      )}
    </>
  )
}

function stateOf({ sentAt, sending, arrives, to, gone, waits }: Proof): string {
  if (sending) return 'Being sent since'
  if (sentAt) return to.length > 0 ? `Not everyone has it: ${to.join(', ')} ${to.length === 1 ? 'is' : 'are'} missing. Sent` : arrives > sentAt ? 'Sent, to arrive' : 'Sent'
  if (gone) return 'Not sent. Another paper for this day has already gone out'
  return waits ? 'Waiting for your review' : 'Not sent'
}

/** The daily paper: what it is, who gets it, and the last one that was made, to change and send */
export function PaperDesk({ options, figures, proof, company, states, zones, yourEmail, admins, canConnect }: Props) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const refresh = () => startRefresh(() => router.refresh())
  const send = (body: object) =>
    post('/api/settings/paper', body).catch((e) => {
      // Someone else may have changed it: show what is there now
      refresh()
      throw e
    })
  const act = useAct(send, refresh, refreshing)
  const open = proof && !proof.sentAt ? proof : null
  /** Every paper gives its articles the same names, so it goes with the paper */
  const [chosen, setChosen] = useState<{ paper: string; id: string } | null>(null)
  const picked = chosen && chosen.paper === open?.madeAt ? chosen.id : null
  const setPicked = (id: string | null) => setChosen(id && open ? { paper: open.madeAt, id } : null)
  const inPaper = open?.articles.filter((a) => !a.out) ?? []
  const article = open && picked === NEW ? blank : inPaper.find((a) => a.id === picked)
  const out = open?.articles.filter((a) => a.out) ?? []
  /** By article. They stay until they are saved, whatever else changes in the paper. */
  const [edits, setEdits] = useKept<Record<string, Edit>>(`paper/${open?.madeAt}`, {})
  const change = (id: string, part: Edit) => setEdits({ ...edits, [id]: { ...edits[id], ...part } })
  /** saved: only these, so that what was typed while they were on their way stays */
  const forget = (id: string, saved?: Edit) => {
    const { [id]: edit = {}, ...others } = edits
    const left = saved ? Object.fromEntries(Object.entries(edit).filter(([part, value]) => value !== saved[part as keyof Edit])) : {}
    setEdits(Object.keys(left).length > 0 ? { ...others, [id]: left } : others)
  }
  const stories = inPaper.filter((a) => a.kind === 'report')
  const unsaved = [...(isChanged(blank, edits[NEW]) ? ['your new article'] : []), ...inPaper.filter((a) => isChanged(a, edits[a.id])).map((a) => `“${a.headline}”`)]
  /** The one that was saved, until the page has caught up with it */
  const [saved, setSaved] = useState<{ id: string; version: string; edit: Edit } | null>(null)
  if (saved && saved.version !== open?.version) {
    setSaved(null)
    forget(saved.id, saved.edit)
    if (picked === saved.id) setPicked(null)
  }

  /** The story that the cursor is in */
  const [story, setStory] = useState<Editor | null>(null)
  const tools = story && !story.isDestroyed ? story : null
  const [writing, setWriting] = useState(false)
  const busy = act.busy || writing
  const desk = useRef<HTMLDivElement>(null)
  const editing = Boolean(article && open)
  useFullWindow(editing, desk)
  // On the whole page, because a button that is pressed and then disabled takes the keyboard's place with it
  useEffect(() => {
    if (!editing || busy) return
    const leave = (e: KeyboardEvent) => {
      // What was typed is kept
      if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) setChosen(null)
    }
    document.addEventListener('keydown', leave)
    return () => document.removeEventListener('keydown', leave)
  }, [editing, busy])
  // Projects change in Linear while this page is open, so it looks again when someone comes back to it
  const checked = useRef(0)
  const mayCheck = open?.hasWork && !editing && !act.busy ? open.version : null
  useEffect(() => {
    if (!mayCheck) return
    const check = async () => {
      if (Date.now() - checked.current < CHECK_AGAIN) return
      checked.current = Date.now()
      // Someone can still ask for it with the button, which says what went wrong
      const found = await post('/api/settings/paper', { action: 'projects', version: mayCheck }).catch(() => null)
      if (found?.changed) startRefresh(() => router.refresh())
    }
    void check()
    addEventListener('focus', check)
    return () => removeEventListener('focus', check)
  }, [mayCheck, router])
  /** Open until it is set up, and then out of the way */
  const [setUp] = useState(!options.on)

  return (
    <Section titleId="paper-title" title="Daily paper" help="A morning email for your own team. It never goes to your readers or on your web page.">
      {/* The same paper in both, so it stays where it was scrolled to: beside its controls, or filling the window while an article is changed */}
      <div
        ref={desk}
        {...(editing ? { role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'edit-title' } : {})}
        className={editing ? 'fixed inset-0 z-40 flex flex-col bg-canvas lg:flex-row' : 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]'}
      >
        {article && open && (
          <EditPanel
            key={`${open.madeAt}/${article.id}`}
            article={article}
            edit={edits[article.id]}
            set={(part) => change(article.id, part)}
            undo={() => forget(article.id)}
            saved={(edit) => setSaved({ id: article.id, version: open.version, edit })}
            // Inside starts at the third story
            places={((n) => (n > 2 ? open.places : open.places.slice(0, n)))(stories.length + (article.id === NEW ? 1 : 0))}
            version={open.version}
            act={act}
            writing={writing}
            setWriting={setWriting}
            close={() => setPicked(null)}
          />
        )}
        {/* Out of the way while an article is changed, with its answers kept */}
        <div className={editing ? 'hidden' : 'space-y-6'}>
          <section aria-label="This paper" className="space-y-3 rounded-xl border border-edge bg-panel p-5">
            {proof && (
              <div>
                <p className={TITLE}>{proof.date}</p>
                <p className="mt-0.5 text-xs text-dim">
                  {stateOf(proof)}{proof.sentAt && <> <SentAt at={proof.arrives > proof.sentAt ? proof.arrives : proof.sentAt} time /></>}. Made <SentAt at={proof.madeAt} time />{proof.by && <>, changed by {proof.by}</>}.
                </p>
              </div>
            )}
            <Steps proof={proof} unsaved={unsaved} options={options} yourEmail={yourEmail} act={act} />
            {(['send', 'test', 'make'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
            {!act.note?.bad && (['out', 'article'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
            {open && !open.hasFigures && (
              <p className="rounded-lg bg-panel-alt px-3 py-2 text-sm text-ink">
                {figures.address ? 'This paper has no figures at the top. Make a new one to add them.' : canConnect ? 'This paper has no figures at the top, because your product isn’t connected yet. Connect it in the settings below.' : 'This paper has no figures at the top, because your product isn’t connected yet. An Account Admin can do that.'}
              </p>
            )}
            {open && open.noRoom.length > 0 && <p role="status" className="rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-ink">Too long for one email, so this is not in it: {open.noRoom.join('; ')}. Shorten or leave out another article to make room.</p>}
            {open?.hasWork && (
              <div className="space-y-2">
                <button type="button" disabled={act.busy} onClick={() => act.run('projects', { action: 'projects', version: open.version }, 'The project dates are as they are in Linear now.')} className="text-sm font-medium text-accent hover:text-ink disabled:opacity-50">{act.busy && act.doing === 'projects' ? 'Reading Linear\u2026' : 'Update the project dates from Linear'}</button>
                <Note note={act.note} at="projects" />
              </div>
            )}
          </section>
          {open && <RunningOrder stories={stories} sections={open.sections} version={open.version} act={act} open={setPicked} add={() => setPicked(NEW)} />}
          {open && out.length > 0 && (
            <section aria-labelledby="out-title" className="rounded-xl border border-edge bg-panel p-5">
              <h4 id="out-title" className={TITLE}>Left out</h4>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {out.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-4">
                    <span className="min-w-0 truncate text-sm text-dim">{a.headline}</span>
                    <button type="button" disabled={act.busy} onClick={() => act.run('out', { action: 'out', version: open.version, id: a.id, out: false }, 'Back in the paper.')} aria-label={`Put back “${a.headline}”`} className={`${SECONDARY} shrink-0 px-3 py-1`}>Put back</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <section aria-label="The last paper" className={`flex min-w-0 flex-col overflow-hidden ${editing ? 'min-h-0 flex-1' : `rounded-xl border border-edge bg-panel lg:sticky lg:top-28 lg:col-start-2 lg:row-span-2 lg:row-start-1 ${proof ? 'h-[75vh] lg:h-[calc(100dvh-11rem)] lg:min-h-96' : ''}`}`}>
          {open && !editing && open.articles.length > 0 && <p className="border-b border-edge px-4 py-2 text-xs text-dim">Click an article to change it, right in the page.</p>}
          {editing && article?.kind === 'report' && (
            <div className="flex shrink-0 flex-wrap items-center border-b border-edge bg-panel [&>*]:border-b-0">
              <RichTextTools key={article.id} editor={tools} disabled={busy} compact="words" />
              {!tools && <p className="px-3 py-1.5 text-xs text-dim">Click in the story to format it.</p>}
            </div>
          )}
          {proof ? (
            <ProofPage key={proof.madeAt} proof={proof} picked={article?.id ?? null} pick={open && !busy ? setPicked : null} unsaved={inPaper.filter((a) => isChanged(a, edits[a.id])).map((a) => a.id)}>
              {(spot) => article && <EditInPage value={withEdit(article, edits[article.id])} photo={edits[article.id]?.photo} set={(part) => change(article.id, part)} company={company} busy={busy} onText={setStory} {...spot} />}
            </ProofPage>
          ) : (
            <p className="p-8 text-center text-sm text-dim">Make one to see how it looks. It is only sent when you say so.</p>
          )}
        </section>
        <details open={setUp} className={editing ? 'hidden' : 'group lg:col-start-1'}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl border border-edge bg-panel px-5 py-3.5 hover:border-accent/40 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className={`block ${TITLE}`}>Settings</span>
              <span className="block text-xs text-dim">{options.on ? `${daysLabel(options.days)} at ${hourLabel(options.hour)}, to ${people(options.readers.length)}${options.reviewer ? ', after a review' : ''}` : 'Off. Choose who gets it and when.'}</span>
            </span>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-dim group-open:rotate-180"><path d="M3 5l4 4 4-4" /></svg>
          </summary>
          <div className="mt-3 space-y-6">
            <Options key={JSON.stringify(options)} saved={options} waits={Boolean(proof?.waits)} states={states} zones={zones} admins={admins} yourEmail={yourEmail} act={act} />
            {canConnect && <Figures key={figures.address} saved={figures} act={act} />}
          </div>
        </details>
      </div>
    </Section>
  )
}
