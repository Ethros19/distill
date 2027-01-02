'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Place } from '@/lib/paper/issue'
import { DELETE, FIELD, PRIMARY, SECONDARY, type Act } from '../act'
import { Note } from '../note'
import { post } from '../use-act'
import type { Article, PlaceName, ReportArticle } from './proof'

/** What was typed and not saved yet */
export type Edit = Partial<Pick<ReportArticle, 'headline' | 'standfirst' | 'text' | 'forUs' | 'plain' | 'place'>> & {
  /** A picture that was just uploaded, by its id */
  photo?: string
  /** What the AI writes it from. Never in the paper itself. */
  notes?: string
  /** Set once the AI wrote it: what was there before, and what it says that the notes don't */
  written?: { before: Pick<Edit, 'headline' | 'standfirst' | 'text'>; check: string[] }
}

/** One that isn't in the paper yet */
export const NEW = 'new'
export const blank: ReportArticle = { id: NEW, kind: 'report', headline: '', standfirst: '', text: '', forUs: '', plain: false, picture: null, credit: '', own: true, place: 'lead', url: '', publication: '', out: false }

const ABOUT = ['notes', 'written']
/** Notes alone change nothing that is in the paper, but they can be all there is of a new article */
export const isChanged = (article: Article, edit: Edit = {}) => (article.id === NEW && Boolean(edit.notes)) || Object.entries(edit).some(([part, value]) => !ABOUT.includes(part) && article[part as keyof Article] !== value)

/** The article with what was typed since */
export const withEdit = (article: Article, edit: Edit = {}): Article => ({ ...article, ...edit })

function bodyOf(value: Article, photo: string | undefined, version: string) {
  const { id, headline } = value
  if (value.kind === 'brief') return { action: 'brief', version, id, text: headline }
  if (value.kind === 'note') return { action: 'note', version, id, headline, text: value.text }
  const { standfirst, text, forUs, plain, place } = value
  return id === NEW ? { action: 'add', version, headline, standfirst, text, place, photo } : { action: 'report', version, id, headline, standfirst, text, forUs, plain, place, photo }
}

const LABEL = 'block text-xs font-medium text-dim'

/** The AI writes the article from a few notes. The words go in the page beside it, where a person reads and changes them. */
function WriteForMe({ value, notes, written, set, busy, writing, setWriting }: { value: ReportArticle; notes: string; written: Edit['written']; set: (part: Edit) => void; busy: boolean; writing: boolean; setWriting: (on: boolean) => void }) {
  const [problem, setProblem] = useState('')
  const button = useRef<HTMLButtonElement>(null)
  const wrote = useRef(false)
  useEffect(() => {
    // Back to the button, which was disabled while it wrote
    if (wrote.current && !writing && document.activeElement === document.body) button.current?.focus({ preventScroll: true })
    wrote.current = writing
  }, [writing])
  const { headline, standfirst, text, place } = value
  const lead = place === 'lead'

  async function write() {
    setProblem('')
    setWriting(true)
    try {
      const { check, ...words } = (await post('/api/settings/paper', { action: 'write', headline, standfirst: lead ? standfirst : '', notes, text, lead })) as { headline: string; standfirst: string; text: string; check: string[] }
      // A figure that was wrong in the last version can be in this one, which was built on it
      const still = (written?.check ?? []).filter((c) => !notes.includes(c) && [words.headline, words.standfirst, words.text].some((w) => w.includes(c)))
      set({ headline: words.headline, text: words.text, ...(lead ? { standfirst: words.standfirst } : {}), written: { before: { headline, standfirst, text }, check: [...new Set([...still, ...check])] } })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setWriting(false)
    }
  }

  return (
    <section aria-labelledby="write-title" className="space-y-3">
      <div>
        <h5 id="write-title" className="text-sm font-medium text-ink">Write it from notes</h5>
        <p className="mt-0.5 text-xs text-dim">Give what you have and AI writes the rest. Or type in the page yourself.</p>
      </div>
      <label className={LABEL}>
        Headline
        <input value={headline} onChange={(e) => set({ headline: e.target.value })} maxLength={200} disabled={busy} placeholder="Leave empty to have one written" className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      {lead && (
        <label className={LABEL}>
          Line under the headline
          <input value={standfirst} onChange={(e) => set({ standfirst: e.target.value })} maxLength={400} disabled={busy} placeholder="Leave empty to have one written" className={`${FIELD} mt-1 block w-full font-normal`} />
        </label>
      )}
      <label className={LABEL}>
        Notes
        <textarea value={notes} onChange={(e) => set({ notes: e.target.value || undefined })} maxLength={8000} rows={7} disabled={busy} placeholder="Who, what, when, and what happens next. Rough notes are fine." className={`${FIELD} mt-1 block w-full font-normal`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button ref={button} type="button" onClick={write} disabled={busy || !notes.trim()} className={text.trim() ? SECONDARY : PRIMARY}>{writing ? 'Writing\u2026' : text.trim() ? 'Rewrite it' : 'Write article'}</button>
        {written && !writing && (
          <button
            type="button"
            disabled={busy}
            onClick={() => set({ ...written.before, written: undefined })}
            className={SECONDARY}
          >
            Put back what I had
          </button>
        )}
      </div>
      {problem && <p role="alert" className="rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{problem}</p>}
      {written && !writing && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm text-ink ${written.check.length > 0 ? 'bg-sig-high/10' : 'bg-panel-alt'}`}>
          {written.check.length > 0 ? `Check this, because your notes don\u2019t say it: ${written.check.join(', ')}.` : 'It is in the page. Read it, and change any word there.'}
        </p>
      )}
    </section>
  )
}

interface Props {
  article: Article
  edit: Edit | undefined
  set: (part: Edit) => void
  undo: () => void
  /** It is on its way into the paper, with this edit */
  saved: (edit: Edit) => void
  /** Where it can go, with this many stories */
  places: PlaceName[]
  version: string
  act: Act
  writing: boolean
  setWriting: (on: boolean) => void
  close: () => void
}

/** Everything about the article that is being changed, beside the paper: the page is tall and a screen is wide, so nothing goes above it */
export function EditPanel({ article, edit, set, undo, saved, places, version, act, writing, setWriting, close }: Props) {
  const value = withEdit(article, edit)
  const isNew = article.id === NEW
  const changed = isChanged(article, edit)
  const { id } = article
  const { doing } = act
  const busy = act.busy || writing
  /** On a phone it takes room from the page, so it can be put away */
  const [open, setOpen] = useState(isNew)

  let from: ReactNode = article.publication
  if (value.kind === 'report' && value.own) from = 'In your own words'
  else if (article.url) from = <>From <a href={article.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{article.publication}</a></>

  return (
    <section aria-labelledby="edit-title" className="flex max-h-[60dvh] shrink-0 flex-col border-b border-edge bg-panel lg:max-h-none lg:w-88 lg:border-b-0 lg:border-r">
      <div className="flex items-start justify-between gap-4 px-4 py-3 lg:px-5 lg:pt-5">
        <div className="min-w-0">
          <h4 id="edit-title" className="text-sm font-medium text-ink">{isNew ? 'New article' : 'Change this article'}</h4>
          <p className="mt-0.5 text-xs text-dim">{from}</p>
        </div>
        <button type="button" onClick={close} disabled={busy} className={`${SECONDARY} shrink-0 px-3 py-1.5`}>Close</button>
      </div>
      {value.kind === 'report' && (
        <>
          <button type="button" aria-expanded={open} aria-controls="edit-more" onClick={() => setOpen(!open)} className="mx-4 mb-3 self-start text-sm font-medium text-accent hover:text-ink lg:hidden">{`${open ? 'Hide' : 'Show'} ${value.own ? 'notes and place' : 'place'}`}</button>
          <div id="edit-more" className={`${open ? '' : 'hidden lg:block'} min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-4 pt-1 lg:px-5`}>
            <label className={LABEL}>
              Place
              <select value={value.place} onChange={(e) => set({ place: e.target.value as Place })} disabled={busy} className={`${FIELD} mt-1 block w-full font-normal`}>
                {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
            {value.own && <WriteForMe value={value} notes={edit?.notes ?? ''} written={edit?.written} set={set} busy={busy} writing={writing} setWriting={setWriting} />}
          </div>
        </>
      )}
      <div className="space-y-3 border-t border-edge px-4 py-3 lg:px-5 lg:py-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !changed}
            onClick={async () => {
              if (await act.run('article', bodyOf(value, edit?.photo, version), isNew ? 'It is in the paper.' : 'Saved. The page is laid out again.')) saved(edit ?? {})
            }}
            className={changed ? PRIMARY : SECONDARY}
          >
            {act.busy && doing === 'article' ? 'Saving\u2026' : isNew ? 'Add it to the paper' : 'Save'}
          </button>
          {changed && <button type="button" onClick={undo} disabled={busy} className={SECONDARY}>{isNew ? 'Start over' : 'Undo changes'}</button>}
          {!isNew && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await act.run('out', { action: 'out', version, id, out: true }, 'Left out. The page is laid out again.')) saved(edit ?? {})
              }}
              className={`${DELETE} px-4 py-2`}
            >
              {act.busy && doing === 'out' ? 'Leaving it out\u2026' : 'Leave it out'}
            </button>
          )}
        </div>
        {act.note?.bad && (['article', 'out'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
      </div>
    </section>
  )
}
