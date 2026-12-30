'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IssueRow } from '@/lib/issues'
import { pageDefaults, type PageSettings } from '@/lib/newsletter-page'
import { squarePhoto } from '../../components/square-photo'
import { Note, type NoteState } from '../note'
import { useKept } from '../use-kept'

const FIELD = 'w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'
const LINK = 'py-1 text-sm text-accent hover:text-ink disabled:opacity-50'
/** Older issues wait behind a button */
const SHOWN = 10

/** What to call a field when the server says it is wrong */
const FIELD_NAMES: Record<string, string> = { address: 'Address', homepage: 'Your website', privacyUrl: 'Privacy policy', color: 'Colour' }

interface Settings {
  page: PageSettings
  name: string
  color: string
}

async function post<T>(body: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/settings/newsletter-page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data
  const name = FIELD_NAMES[data.field]
  throw new Error(`${name ? `${name}: ` : ''}${data.error ?? 'Something went wrong. Try again.'}`)
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-dim">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 border-t border-edge-dim pt-4 first:border-0 first:pt-0">
      <legend className="float-left mb-3 w-full text-sm font-medium text-ink">{title}</legend>
      <div className="clear-both space-y-4">{children}</div>
    </fieldset>
  )
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** here: this app's own address, when it is known */
export function WebPage({ settings: initial, issues, hasPhoto, here }: { settings: Settings; issues: IssueRow[]; hasPhoto: boolean; here: string | null }) {
  const router = useRouter()
  const [saved, setSaved] = useState(initial)
  const [settings, setSettings] = useKept('web-page', saved)
  const [show, setShow] = useState<'page' | 'issue'>('page')
  const [allIssues, setAllIssues] = useState(false)
  const [html, setHtml] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [redraw, setRedraw] = useState(0)
  const [working, setWorking] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [note, setNote] = useState<NoteState | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const firstPreview = useRef(true)

  const { page } = settings
  const defaults = pageDefaults(page)
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved)
  const address = (p: PageSettings) => p.address || `${here ?? ''}/news`
  const set = (patch: Partial<PageSettings>) => change({ ...settings, page: { ...page, ...patch } })
  function change(next: Settings) {
    setSettings(next)
    setNote(null)
  }

  // Redraw shortly after typing stops
  useEffect(() => {
    const abort = new AbortController()
    const timer = setTimeout(
      async () => {
        try {
          setHtml((await post<{ html: string }>({ action: 'preview', settings, show }, abort.signal)).html)
          setPreviewError('')
        } catch (e) {
          if (!abort.signal.aborted) setPreviewError(message(e))
        }
      },
      firstPreview.current ? 0 : 400,
    )
    firstPreview.current = false
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [settings, show, redraw])

  // Leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  /** at: where the person did it, which is where they are told how it went */
  async function run(at: string, action: () => Promise<string>) {
    setWorking(true)
    setNote(null)
    setConfirming(false)
    try {
      setNote({ at, text: await action() })
      setRedraw((n) => n + 1)
      router.refresh()
    } catch (e) {
      setNote({ at, text: message(e), bad: true })
    } finally {
      setWorking(false)
    }
  }

  const save = (at: string, next: Settings, done: string) =>
    run(at, async () => {
      const { page: kept } = await post<{ page: PageSettings }>({ action: 'save', settings: next })
      setSaved({ ...next, page: kept })
      setSettings({ ...next, page: kept })
      return done
    })

  async function copy(id: string) {
    setNote(null)
    try {
      const issue = post<{ title: string; html: string }>({ action: 'copy', id })
      const as = (type: string, text: (i: { title: string; html: string }) => string) => issue.then((i) => new Blob([text(i)], { type }))
      // Given as promises, because Safari only allows copying at the moment of the click
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': as('text/html', (i) => i.html),
          'text/plain': as('text/plain', (i) => new DOMParser().parseFromString(i.html.replace(/<\/(p|h2)>/g, '\n\n'), 'text/html').body.textContent ?? ''),
        }),
      ])
      setCopied(id)
    } catch (e) {
      setNote({ at: `issue-${id}`, text: e instanceof DOMException ? "Your browser didn't allow copying. Try again, or use another browser." : message(e), bad: true })
    }
  }

  const input = (key: 'covers' | 'company' | 'author' | 'role' | 'homepage' | 'address' | 'button' | 'note' | 'privacyUrl', max: number, placeholder = '') => (
    <input value={page[key]} maxLength={max} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} className={FIELD} />
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-edge bg-panel p-5">
        <div className="min-w-0">
          <h4 className="text-sm font-medium text-ink">{saved.page.on ? 'Your page is public' : "Your page isn't public yet"}</h4>
          <p className="mt-1 break-words text-sm text-dim">
            {saved.page.on ? <a href={address(saved.page)} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{address(saved.page).replace(/^https?:\/\//, '')}</a> : 'Set it up below, and check the preview. Only people who can sign in see it until you turn it on.'}
          </p>
        </div>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-ink">{saved.page.on ? 'Take it offline? Links people have saved will stop working.' : 'Anyone will be able to see it.'}</p>
            <button onClick={() => save('public', { ...settings, page: { ...page, on: !saved.page.on } }, saved.page.on ? 'The page is offline.' : 'The page is public.')} disabled={working} className={PRIMARY}>{saved.page.on ? 'Take it offline' : 'Make it public'}</button>
            <button onClick={() => setConfirming(false)} className={SECONDARY}>Cancel</button>
          </div>
        ) : (
          <button onClick={() => setConfirming(true)} disabled={working} className={saved.page.on ? SECONDARY : PRIMARY}>{saved.page.on ? 'Take it offline' : 'Make it public'}</button>
        )}
        {note?.at === 'public' && <div className="basis-full"><Note note={note} at="public" /></div>}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save('form', settings, 'Saved.')
          }}
          className="space-y-5 rounded-xl border border-edge bg-panel p-5"
        >
          <Group title="The newsletter">
            <Field label="Name" hint="Also at the top of the email and in its subject line.">
              <input value={settings.name} maxLength={80} onChange={(e) => change({ ...settings, name: e.target.value })} className={FIELD} />
            </Field>
            <Field label="What it's about" hint="Stories about this are chosen first, starting with the next newsletter.">{input('covers', 200, 'Such as: event technology and finance')}</Field>
            <Field label="Introduction">
              <textarea rows={3} maxLength={300} value={page.intro} placeholder={defaults.intro} onChange={(e) => set({ intro: e.target.value })} className={FIELD} />
            </Field>
            <Field label="Company name" hint="As readers know you. Leave it empty to use the name in Settings.">{input('company', 80)}</Field>
            <Field label="Colour" hint="Used in the email too.">
              <input type="color" value={settings.color} onChange={(e) => change({ ...settings, color: e.target.value })} className="h-10 w-20 cursor-pointer rounded-lg border border-edge bg-canvas p-1" />
            </Field>
          </Group>

          <Group title="Who writes it">
            <Field label="Name">{input('author', 80)}</Field>
            <Field label="Role">{input('role', 80, 'Such as: founder of Acme')}</Field>
            <Field label="About them">
              <textarea rows={3} maxLength={600} value={page.bio} onChange={(e) => set({ bio: e.target.value })} className={FIELD} />
            </Field>
            <div>
              <Field label="Photo" hint="A JPG or PNG. It is cropped to a square, and saved straight away.">
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={working}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) run('photo', async () => {
                      await post({ action: 'photo', photo: await squarePhoto(file) })
                      return 'Photo saved.'
                    })
                  }}
                  className="block w-full text-sm text-dim file:mr-3 file:rounded-lg file:border file:border-edge file:bg-panel file:px-3 file:py-2 file:text-sm file:text-dim"
                />
              </Field>
              {hasPhoto && <button type="button" onClick={() => run('photo', async () => { await post({ action: 'photo', photo: null }); return 'Photo removed.' })} disabled={working} className={LINK}>Remove photo</button>}
              <Note note={note} at="photo" />
            </div>
            <Field label="How it's made" hint="Readers trust it more when you say that AI helps and a person decides.">
              <textarea rows={7} maxLength={1000} value={page.how} placeholder={defaults.how} onChange={(e) => set({ how: e.target.value })} className={FIELD} />
            </Field>
          </Group>

          <Group title="Signing up">
            <Field label="Button">{input('button', 30, defaults.button)}</Field>
            <Field label="Line under it">{input('note', 120, defaults.note)}</Field>
            <Field label="Privacy policy">{input('privacyUrl', 500, 'acme.com/privacy')}</Field>
          </Group>

          <Group title="Where it lives">
            <Field label="Your website" hint="The logo at the top links to it.">{input('homepage', 500, 'acme.com')}</Field>
            <Field label="Address" hint={<>Leave this empty to use {here ? `${here.replace(/^https?:\/\//, '')}/news` : 'the address of this site'}. Only fill it in once your own website is set up to show the page, or its links won&apos;t work.</>}>{input('address', 500, 'acme.com/news')}</Field>
          </Group>

          <div className="space-y-3 border-t border-edge-dim pt-4">
            <div className="flex items-center gap-3">
              <button type="submit" disabled={!dirty || working} className={PRIMARY}>{working ? 'Working\u2026' : 'Save'}</button>
              {dirty && <p className="text-xs text-muted">Not saved yet</p>}
            </div>
            <Note note={note} at="form" />
          </div>
        </form>

        <div className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-24">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-2">
            <p className="text-sm font-medium text-ink">Preview</p>
            <div className="flex gap-1">
              {(['page', 'issue'] as const).map((v) => (
                <button key={v} aria-pressed={show === v} onClick={() => setShow(v)} className={`rounded-lg px-3 py-2 text-sm ${show === v ? 'bg-panel-alt font-medium text-ink' : 'text-dim hover:text-ink'}`}>{v === 'page' ? 'The page' : 'One issue'}</button>
              ))}
            </div>
          </div>
          {previewError && <p className="px-4 py-3 text-sm text-sig-high">{previewError}</p>}
          <iframe title="Web page preview" sandbox="" srcDoc={html} className="block h-[75vh] w-full bg-white" />
        </div>
      </div>

      <section className="space-y-3 rounded-xl border border-edge bg-panel p-5">
        <h4 className="text-sm font-medium text-ink">Issues</h4>
        <p className="text-sm text-dim">Copy for my website copies an issue with its headings and links, ready to paste into a blog on any site. To correct an issue that is on the page, choose Edit.</p>
        {issues.length === 0 ? (
          <p className="text-sm text-dim">There isn&apos;t a newsletter yet. One is written with each weekly synthesis that finds market news.</p>
        ) : (
          <ul className="divide-y divide-edge-dim">
            {(allIssues ? issues : issues.slice(0, SHOWN)).map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="text-sm text-ink">{issue.headline}</p>
                  <p className="text-xs text-muted">{issue.label && `${issue.label}, `}{day(issue.date)}, {issue.state === 'live' ? 'on the page' : issue.state === 'scheduled' ? 'goes on the page when it is sent' : 'not on the page'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  {issue.state === 'live' && <Link href={`/dashboard/publish/web-page/${issue.id}`} aria-label={`Edit ${issue.headline}`} className={LINK}>Edit</Link>}
                  <button onClick={() => copy(issue.id)} className={LINK}>{copied === issue.id ? 'Copied' : 'Copy for my website'}</button>
                  {issue.state === 'off' ? (
                    <button onClick={() => run(`issue-${issue.id}`, async () => { await post({ action: 'publish', id: issue.id }); return saved.page.on ? 'It is on the page. That can take a minute to show.' : "It is on the page, which isn't public yet." })} disabled={working} className={LINK}>Put on the page</button>
                  ) : (
                    <button onClick={() => run(`issue-${issue.id}`, async () => { await post({ action: 'remove', id: issue.id }); return 'It is off the page. That can take a minute or two to show.' })} disabled={working} className={LINK}>Take off the page</button>
                  )}
                </div>
                {note?.at === `issue-${issue.id}` && <div className="basis-full"><Note note={note} at={`issue-${issue.id}`} /></div>}
              </li>
            ))}
          </ul>
        )}
        {!allIssues && issues.length > SHOWN && <button onClick={() => setAllIssues(true)} className={LINK}>Show all {issues.length} issues</button>}
      </section>
    </div>
  )
}
