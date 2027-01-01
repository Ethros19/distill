'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { takeTitle, type PublishedIssue, type Source } from '@/lib/newsletter-page'
import { RichTextEditor } from '../../../../components/rich-text-editor'
import { PRIMARY, SECONDARY } from '../../../act'
import { ArticleCanvas } from '../../../article-canvas'
import { CanvasPicture } from '../../../canvas-picture'
import { Note, type NoteState } from '../../../note'
import { useKept } from '../../../use-kept'
import { ScreenFrame } from '../../../../components/screen-frame'

const FIELD = 'field-sizing-content block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm font-normal leading-relaxed text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const REMOVE = 'py-1 text-sm text-dim hover:text-sig-high'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const lines = (sources: Source[]) => sources.map((s) => s.url).join('\n')
const urls = (text: string) => text.split(/\s+/).filter(Boolean)

/** The issue as boxes to type in. Links are one on each line. */
const formOf = (issue: PublishedIssue) => ({
  headline: issue.headline,
  intro: issue.intro,
  correction: issue.correction ?? '',
  take: issue.take ?? '',
  items: issue.items.map((i, from) => ({ from, title: i.title, what: i.what, why: i.why ?? '', help: i.help ?? '', helpPage: i.helpPage ?? '', links: lines(i.sources), picture: Boolean(i.picture) })),
  also: issue.also.map((a, from) => ({ from, text: a.text, links: lines(a.sources) })),
  headlines: issue.read.headlines.map((h, from) => ({ ...h, from })),
  // An issue about one story has these in place of items
  topic: issue.topic && { ...issue.topic, takeHeading: issue.topic.takeHeading ?? '', picture: Boolean(issue.topic.picture) },
})
type Form = ReturnType<typeof formOf>

const editOf = (form: Form) => ({
  ...form,
  items: form.items.map(({ links, ...item }) => ({ ...item, sources: urls(links) })),
  also: form.also.map(({ text, links }) => ({ text, sources: urls(links) })),
  headlines: form.headlines.map(({ title, mark }) => ({ title, mark })),
})

async function post<T>(body: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/settings/newsletter-page', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
  return data
}
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

function Box({ label, hint, value, onChange, rows = 2 }: { label: string; hint?: string; value: string; onChange: (value: string) => void; rows?: number }) {
  return (
    <label className="block text-xs font-medium text-dim">
      <span className="mb-1 block">{label}</span>
      <textarea rows={rows} maxLength={5000} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
      {hint && <span className="mt-1 block font-normal text-muted">{hint}</span>}
    </label>
  )
}

function Group({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 p-5">
      <div className="flex items-baseline justify-between gap-4">
        <h4 className="text-sm font-medium text-ink">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Corrects an issue people can already read. Nothing changes for them until it is saved. html: the page of an article, ready to type on. A survey of the news has boxes for each story instead. author: named on the web page. */
export function IssueEditor({ id, issue, address, html: editable, author }: { id: string; issue: PublishedIssue; address: string | null; html: string; author: string }) {
  const router = useRouter()
  const [saved, setSaved] = useState(() => formOf(issue))
  const [was, setWas] = useState(issue.editedAt ?? null)
  const [form, setForm] = useKept(`issue:${id}:${was}`, saved)
  const [html, setHtml] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<NoteState | null>(null)
  const first = useRef(true)
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)

  function change(patch: Partial<Form>) {
    setForm({ ...form, ...patch })
    setNote(null)
  }
  const story = (n: number, patch: Partial<Form['items'][number]>) => change({ items: form.items.map((item, i) => (i === n ? { ...item, ...patch } : item)) })
  const topic = (patch: Partial<NonNullable<Form['topic']>>) => form.topic && change({ topic: { ...form.topic, ...patch } })
  const also = (n: number, patch: Partial<Form['also'][number]>) => change({ also: form.also.map((item, i) => (i === n ? { ...item, ...patch } : item)) })

  // Redraw shortly after typing stops
  useEffect(() => {
    // An article is its own preview
    if (form.topic) return
    const abort = new AbortController()
    const timer = setTimeout(
      async () => {
        try {
          setHtml((await post<{ html: string }>({ action: 'preview-issue', id, edit: editOf(form) }, abort.signal)).html)
          setPreviewError('')
        } catch (e) {
          if (!abort.signal.aborted) setPreviewError(message(e))
        }
      },
      first.current ? 0 : 400,
    )
    first.current = false
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [form, id])

  // Leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function save() {
    setSaving(true)
    setNote(null)
    try {
      const { editedAt } = await post<{ editedAt: string }>({ action: 'edit', id, was, edit: editOf(form) })
      // Counted from the stories as they are saved now
      const now: Form = { ...form, items: form.items.map((item, from) => ({ ...item, from })), also: form.also.map((item, from) => ({ ...item, from })), headlines: form.headlines.map((item, from) => ({ ...item, from })) }
      setSaved(now)
      setForm(now)
      setWas(editedAt)
      setNote({ at: 'save', text: address ? 'Saved. The page can take a minute or two to show it.' : "Saved. The page isn't public yet." })
      router.refresh()
    } catch (e) {
      setNote({ at: 'save', text: message(e), bad: true })
    } finally {
      setSaving(false)
    }
  }

  const buttons = (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || saving} className={PRIMARY}>{saving ? 'Saving\u2026' : 'Save to the page'}</button>
        {dirty && <button type="button" onClick={() => { setForm(saved); setNote(null) }} disabled={saving} className={SECONDARY}>Undo changes</button>}
        {dirty && <p className="text-xs text-dim">Not saved yet</p>}
      </div>
      <Note note={note} at="save" />
    </>
  )

  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <h3 className="text-balance break-words font-display text-3xl leading-[1.15] text-ink">{saved.headline}</h3>
        <p className="mt-2 text-sm text-dim">
          {day(issue.at)}. This changes the web page only: the email people already have stays as it was.
          {address && <> <a href={address} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">See it on the page</a></>}
        </p>
      </div>

      {form.topic ? (
        <ArticleCanvas
          html={editable}
          words={{ ...form.topic, headline: form.headline, intro: form.intro, correction: form.correction, take: form.take }}
          set={({ headline, intro, correction, take, ...patch }) => {
            const own = Object.fromEntries(Object.entries({ headline, intro, correction, take }).filter(([, value]) => value !== undefined))
            change({ ...own, topic: { ...form.topic!, ...patch } })
          }}
          signed={issue.takeBy ? { name: issue.takeBy.name, photo: issue.takeBy.photo ?? null } : null}
          takeTitle={takeTitle(issue.takeBy?.name ?? author)}
          picture={<CanvasPicture picture={form.topic.picture && issue.topic?.picture ? { src: `/news${issue.topic.picture.path}`, alt: issue.topic.picture.alt } : undefined} off={saving} remove={() => topic({ picture: false })} />}
          disabled={saving}
        >
          {buttons}
        </ArticleCanvas>
      ) : (
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <div className="rounded-xl border border-edge bg-panel">
          <div className="divide-y divide-edge">
            <Group title="Opening">
              <Box label="Headline" hint="The issue's web address stays the same, so links to it keep working." value={form.headline} onChange={(headline) => change({ headline })} />
              <Box label="Introduction" rows={3} value={form.intro} onChange={(intro) => change({ intro })} />
              <Box label="Correction note, if readers should know" hint="Shown near the top. Leave it empty for a small fix, such as a typo." value={form.correction} onChange={(correction) => change({ correction })} />
              <div>
                <p id="take-label" className="mb-1 text-xs font-medium text-dim">Personal take</p>
                <RichTextEditor compact labelledBy="take-label" value={form.take} onChange={(take) => change({ take })} disabled={saving} />
              </div>
            </Group>

            {form.items.map((item, n) => (
              <Group key={item.from} title={`Story ${n + 1}`} action={form.items.length > 1 && <button type="button" aria-label={`Remove story ${n + 1}`} onClick={() => change({ items: form.items.filter((_, i) => i !== n) })} className={REMOVE}>Remove</button>}>
                <Box label="Title" value={item.title} onChange={(title) => story(n, { title })} />
                <Box label="What happened" rows={3} value={item.what} onChange={(what) => story(n, { what })} />
                <Box label="Why it matters" value={item.why} onChange={(why) => story(n, { why })} />
                <Box label="How you help" value={item.help} onChange={(help) => story(n, { help })} />
                {item.help && <Box label="Link that shows how" rows={1} value={item.helpPage} onChange={(helpPage) => story(n, { helpPage })} />}
                <Box label="Source links" hint="One on each line." rows={1} value={item.links} onChange={(links) => story(n, { links })} />
                {item.picture && <button type="button" aria-label={`Remove the picture from story ${n + 1}`} onClick={() => story(n, { picture: false })} className={REMOVE}>Remove picture</button>}
              </Group>
            ))}

            {form.also.length > 0 && (
              <Group title="Also worth knowing">
                {form.also.map((item, n) => (
                  <div key={item.from} className="space-y-2">
                    <Box label={`Line ${n + 1}`} value={item.text} onChange={(text) => also(n, { text })} />
                    <Box label="Source links" rows={1} value={item.links} onChange={(links) => also(n, { links })} />
                    <button type="button" aria-label={`Remove line ${n + 1}`} onClick={() => change({ also: form.also.filter((_, i) => i !== n) })} className={REMOVE}>Remove</button>
                  </div>
                ))}
              </Group>
            )}

            {form.headlines.length > 0 && (
              <Group title="What you read">
                <p className="text-sm text-dim">The list beside the sign-up box on your front page. It only shows while this is your newest issue.</p>
                {form.headlines.map((item, n) => (
                  <div key={item.from}>
                    <Box label={`Line ${n + 1}`} rows={1} value={item.title} onChange={(title) => change({ headlines: form.headlines.map((h, i) => (i === n ? { ...h, title } : h)) })} />
                    <button type="button" aria-label={`Remove what you read, line ${n + 1}`} onClick={() => change({ headlines: form.headlines.filter((_, i) => i !== n) })} className={REMOVE}>Remove</button>
                  </div>
                ))}
              </Group>
            )}
          </div>

          <div className="sticky bottom-14 space-y-3 rounded-b-xl border-t border-edge bg-panel p-5 sm:bottom-11">
            {buttons}
          </div>
        </div>

        <section aria-label="Preview" className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-28">
          <p className="border-b border-edge px-4 py-3 text-sm font-medium text-ink">Preview</p>
          {previewError && <p role="alert" className="px-4 py-3 text-sm text-sig-high">{previewError}</p>}
          <ScreenFrame title="Issue preview" html={html} height="h-[75vh] lg:h-[calc(100vh-17rem)] lg:min-h-96" />
        </section>
      </div>
      )}
    </div>
  )
}
