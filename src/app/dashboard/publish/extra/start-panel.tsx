'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { LABEL, LABEL_MAX } from '@/lib/extra-label'
import { TOPIC_MAX } from '@/lib/topic-issue'
import { FIELD, PRIMARY, SECONDARY } from '../act'
import { LoadIssue } from '../load-issue'
import { Note } from '../note'
import { post, useAct } from '../use-act'

export const EXTRA_API = '/api/settings/newsletter/extra'

type Way = 'topic' | 'file' | 'blank'
const WAYS: { way: Way; title: string; text: string }[] = [
  { way: 'topic', title: 'From a topic', text: 'Distill reads the full articles about it and writes the issue.' },
  { way: 'file', title: 'From a file', text: 'You have an issue that was written somewhere else.' },
  { way: 'blank', title: 'A blank page', text: 'You write it yourself.' },
]

/** The ways to start an extra issue. extra: one that was made but not started, or that is started again when it has words already. */
export function StartPanel({ extra, again = false, onDone }: { extra?: { id: string; label: string }; again?: boolean; onDone?: () => void }) {
  const router = useRouter()
  const [moving, startMove] = useTransition()
  const [label, setLabel] = useState(extra?.label ?? LABEL)
  const [way, setWay] = useState<Way>('topic')
  const [topic, setTopic] = useState('')
  /** Made once, however often starting it is tried */
  const made = useRef(extra)

  async function ready(): Promise<string> {
    const name = label.trim()
    if (!made.current) made.current = { id: String((await post(EXTRA_API, { action: 'start', label: name })).id), label: name }
    else if (made.current.label !== name) {
      await post(EXTRA_API, { action: 'label', id: made.current.id, label: name })
      made.current = { ...made.current, label: name }
    }
    return made.current.id
  }

  const act = useAct(
    async (body) => post(EXTRA_API, { ...body, id: await ready() }),
    () => {
      onDone?.()
      startMove(() => {
        if (!extra) router.push(`/dashboard/publish/extra/${made.current!.id}`)
        router.refresh()
      })
    },
    moving,
  )
  const { busy, doing } = act
  const nameless = !label.trim()

  return (
    <section aria-labelledby="start-title" className="max-w-3xl space-y-5 rounded-xl border border-edge bg-panel p-5">
      <h4 id="start-title" className="text-sm font-medium text-ink">{again ? 'Start it again' : 'Start an issue'}</h4>
      {!again && (
        <label className="block text-sm text-ink">
          Title of this issue
          <input value={label} maxLength={LABEL_MAX} disabled={busy} onChange={(e) => setLabel(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
          <span className="mt-1 block text-sm text-dim">Readers see this in place of the newsletter&apos;s name: first in the subject line, and at the top of the email. For example, &ldquo;Q4 trends in event finance&rdquo;.</span>
        </label>
      )}
      <fieldset className="space-y-2">
        <legend className="text-sm text-ink">How to start</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {WAYS.filter((w) => !again || w.way !== 'blank').map((w) => (
            <label key={w.way} className={`flex items-start gap-3 rounded-lg border p-4 ${way === w.way ? 'border-accent bg-accent-wash' : 'border-edge hover:border-accent/40'} ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="radio" name="way" checked={way === w.way} disabled={busy} onChange={() => setWay(w.way)} className="mt-0.5 accent-[var(--accent)]" />
              <span>
                <span className="block text-sm font-medium text-ink">{w.title}</span>
                <span className="mt-0.5 block text-sm text-dim">{w.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {again && <p className="text-sm text-ink">This replaces the words you have now, with any changes you made to them. {way === 'topic' ? 'Your take, your own moment and your sign-off stay.' : 'Your take stays, unless the file has one.'}</p>}

      {way === 'topic' && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            act.run('write', { action: 'write', topic: topic.trim() }, 'Written. Read it, then add your take.')
          }}
        >
          <label className="block text-sm text-ink">
            What is it about?
            <input value={topic} maxLength={TOPIC_MAX} disabled={busy} placeholder="Such as: why are hotel rates up?" onChange={(e) => setTopic(e.target.value)} className={`${FIELD} mt-1 block w-full`} />
            <span className="mt-1 block text-sm text-dim">Distill needs to have read an article about it in the last 45 days.</span>
          </label>
          <button disabled={busy || nameless || topic.trim().length < 3} className={PRIMARY}>{busy && doing === 'write' ? 'Writing\u2026' : 'Write this issue'}</button>
          {busy && doing === 'write' && <p role="status" className="text-sm text-dim">Distill is reading the full articles and writing. This can take a few minutes, so keep this page open.</p>}
        </form>
      )}
      {way === 'file' && <div className="text-sm">{nameless ? <p className="text-dim">Give the issue a title first.</p> : <LoadIssue act={act} label="Choose the file" />}</div>}
      {way === 'blank' && <button type="button" onClick={() => act.run('blank', { action: 'blank' }, 'Ready to write.')} disabled={busy || nameless} className={PRIMARY}>{busy && doing === 'blank' ? 'Opening\u2026' : 'Open a blank page'}</button>}
      {again && <button type="button" onClick={onDone} disabled={busy} className={SECONDARY}>Cancel</button>}
      {(['write', 'load', 'blank'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
    </section>
  )
}
