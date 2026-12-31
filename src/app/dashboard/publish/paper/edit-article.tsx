'use client'

import { useState } from 'react'
import type { Place } from '@/lib/paper/issue'
import { uploadPicture } from '../../components/upload-picture'
import { DELETE, FIELD, PRIMARY, SECONDARY, type Act } from '../act'
import { InView, Note } from '../note'
import type { Article, PlaceName, ReportArticle } from './proof'

const LABEL = 'block text-xs font-medium text-dim'
const INPUT = `${FIELD} mt-1 block w-full font-normal`

/** What was typed and not saved yet */
export type Edit = Partial<Pick<ReportArticle, 'headline' | 'standfirst' | 'text' | 'forUs' | 'plain' | 'place'>> & {
  /** A picture that was just uploaded, by its id */
  photo?: string
}

/** One that isn't in the paper yet */
export const NEW = 'new'
export const blank: ReportArticle = { id: NEW, kind: 'report', headline: '', standfirst: '', text: '', forUs: '', plain: false, hasPicture: false, own: true, place: 'lead', url: '', publication: '', out: false }

export const isChanged = (article: Article, edit: Edit = {}) => Object.entries(edit).some(([part, value]) => article[part as keyof Article] !== value)

/** Narrower than this looks blurred in the paper */
const MIN_WIDTH = 600

function PictureField({ value, photo, set, busy, onBusy }: { value: ReportArticle; photo?: string; set: (part: Edit) => void; busy: boolean; onBusy: (busy: boolean) => void }) {
  const [problem, setProblem] = useState('')
  const add = async (file: File) => {
    setProblem('')
    onBusy(true)
    try {
      set({ photo: await uploadPicture(file, { minWidth: MIN_WIDTH, noTaller: true }), plain: false })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      onBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      {value.hasPicture && !photo && (
        <label className="flex items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={!value.plain} onChange={(e) => set({ plain: !e.target.checked })} className="h-4 w-4 accent-accent" />
          Show its picture
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className={`${SECONDARY} inline-block px-3 py-1.5 focus-within:outline-2 focus-within:outline-accent ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
          {busy ? 'Adding\u2026' : value.hasPicture || photo ? 'Use another picture' : 'Add a picture'}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void add(file)
            }}
          />
        </label>
        {photo && <p role="status" className="text-xs text-dim">Ready. Save to see it in the paper.</p>}
      </div>
      {problem && <p role="alert" className="rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{problem}</p>}
      <p className="text-xs text-dim">Printed in black dots like the others, and trimmed to a wide shape.</p>
    </div>
  )
}

/** places: where it can go, with this many stories */
function ReportFields({ value, photo, set, company, places }: { value: ReportArticle; photo?: string; set: (part: Edit) => void; company: string; places: PlaceName[] }) {
  const leads = value.place === 'lead'
  // What was typed meanwhile would be lost when the picture arrives
  const [adding, setAdding] = useState(false)
  return (
    <fieldset disabled={adding} className="space-y-4">
      <label className={LABEL}>
        Headline
        <textarea value={value.headline} onChange={(e) => set({ headline: e.target.value })} rows={2} maxLength={200} required className={INPUT} />
      </label>
      {leads && (
        <label className={LABEL}>
          Line under the headline
          <textarea value={value.standfirst} onChange={(e) => set({ standfirst: e.target.value })} rows={2} maxLength={400} className={INPUT} />
        </label>
      )}
      <label className={LABEL}>
        Story
        <textarea value={value.text} onChange={(e) => set({ text: e.target.value })} rows={value.own ? 7 : 12} maxLength={8000} className={`${INPUT} leading-relaxed`} />
        <span className="mt-1 block font-normal">Leave an empty line between paragraphs.</span>
      </label>
      {leads && !value.own && (
        <label className={LABEL}>
          What it means for {company}
          <textarea value={value.forUs} onChange={(e) => set({ forUs: e.target.value })} rows={3} maxLength={1000} className={INPUT} />
        </label>
      )}
      <label className={LABEL}>
        Place
        <select value={value.place} onChange={(e) => set({ place: e.target.value as Place })} className={INPUT}>
          {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <PictureField value={value} photo={photo} set={set} busy={adding} onBusy={setAdding} />
    </fieldset>
  )
}

/** One article of the paper, to write, change or leave out. It takes the place of the settings while it is open. */
export function EditArticle({ article, edit, set, undo, saved, places, version, company, act, close }: { article: Article; edit: Edit | undefined; set: (part: Edit) => void; undo: () => void; saved: (edit: Edit) => void; places: PlaceName[]; version: string; company: string; act: Act; close: () => void }) {
  const { photo, ...words } = edit ?? {}
  const value: Article = { ...article, ...words }
  const isNew = article.id === NEW
  const changed = isChanged(article, edit)
  const { id } = article
  const { busy, doing } = act

  return (
    <InView when={id}>
      <form
        aria-label={isNew ? 'Add an article' : 'Change this article'}
        onSubmit={async (e) => {
          e.preventDefault()
          const body = value.kind === 'brief' ? { action: 'brief', version, id, text: value.headline } : value.kind === 'note' ? { action: 'note', version, id, headline: value.headline, text: value.text } : isNew ? { action: 'add', version, headline: value.headline, standfirst: value.standfirst, text: value.text, place: value.place, photo } : { action: 'report', version, id, headline: value.headline, standfirst: value.standfirst, text: value.text, forUs: value.forUs, plain: value.plain, place: value.place, photo }
          if (await act.run('article', body, isNew ? 'It is in the paper.' : 'Saved. The page is laid out again.', isNew ? 'add' : 'article')) {
            saved(edit ?? {})
            if (isNew) close()
          }
        }}
        className="space-y-4 rounded-xl border border-accent/40 bg-panel p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h4 className="text-sm font-medium text-ink">{isNew ? 'Add an article' : 'Change this article'}</h4>
            <p className="mt-0.5 text-xs text-dim">{value.kind === 'report' && value.own ? 'In your own words' : !article.url ? article.publication : <>From <a href={article.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{article.publication}</a></>}</p>
          </div>
          <button type="button" onClick={close} className={`${SECONDARY} shrink-0 px-3 py-1.5`}>Close</button>
        </div>
        {value.kind === 'report' ? (
          <ReportFields value={value} photo={photo} set={set} company={company} places={places} />
        ) : value.kind === 'note' ? (
          <>
            <label className={LABEL}>
              Headline
              <textarea value={value.headline} onChange={(e) => set({ headline: e.target.value })} rows={2} maxLength={200} required className={INPUT} />
            </label>
            <label className={LABEL}>
              What was said
              <textarea value={value.text} onChange={(e) => set({ text: e.target.value })} rows={6} maxLength={1000} className={`${INPUT} leading-relaxed`} />
            </label>
          </>
        ) : (
          <label className={LABEL}>
            In short
            <textarea value={value.headline} onChange={(e) => set({ headline: e.target.value })} rows={4} maxLength={500} required className={INPUT} />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !changed} className={changed ? PRIMARY : SECONDARY}>{busy && doing === 'article' ? 'Saving\u2026' : isNew ? 'Add it to the paper' : 'Save'}</button>
          {changed && <button type="button" onClick={undo} disabled={busy} className={SECONDARY}>{isNew ? 'Start over' : 'Undo changes'}</button>}
          {!isNew && <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await act.run('out', { action: 'out', version, id, out: true }, 'Left out. The page is laid out again.')) {
                saved(edit ?? {})
                close()
              }
            }}
            className={`${DELETE} px-4 py-2`}
          >
            {busy && doing === 'out' ? 'Leaving it out\u2026' : 'Leave it out'}
          </button>}
        </div>
        <Note note={act.note} at="article" />
        {act.note?.bad && <Note note={act.note} at="out" />}
      </form>
    </InView>
  )
}
