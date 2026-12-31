'use client'

import type { Place } from '@/lib/paper/issue'
import { DELETE, FIELD, PRIMARY, SECONDARY, type Act } from '../act'
import { InView, Note } from '../note'
import type { Article, ReportArticle } from './proof'

const LABEL = 'block text-xs font-medium text-dim'
const INPUT = `${FIELD} mt-1 block w-full font-normal`

const PLACE: { value: Place; label: string }[] = [
  { value: 'lead', label: 'Leads the front page' },
  { value: 'front', label: 'Front page, below the lead' },
  { value: 'inside', label: 'Inside, with its subject' },
]

/** What was typed and not saved yet */
export type Edit = Partial<Pick<ReportArticle, 'headline' | 'standfirst' | 'text' | 'forUs' | 'plain' | 'place'>>

export const isChanged = (article: Article, edit: Edit = {}) => Object.entries(edit).some(([part, value]) => article[part as keyof Article] !== value)

/** places: how many there are, with this many stories */
function ReportFields({ value, set, company, places }: { value: ReportArticle; set: (part: Edit) => void; company: string; places: number }) {
  const leads = value.place === 'lead'
  return (
    <>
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
        <textarea value={value.text} onChange={(e) => set({ text: e.target.value })} rows={12} maxLength={8000} className={`${INPUT} leading-relaxed`} />
        <span className="mt-1 block font-normal">Leave an empty line between paragraphs.</span>
      </label>
      {leads && (
        <label className={LABEL}>
          What it means for {company}
          <textarea value={value.forUs} onChange={(e) => set({ forUs: e.target.value })} rows={3} maxLength={1000} className={INPUT} />
        </label>
      )}
      <label className={LABEL}>
        Place
        <select value={value.place} onChange={(e) => set({ place: e.target.value as Place })} className={INPUT}>
          {PLACE.slice(0, places).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      {value.hasPicture && (
        <label className="flex items-center gap-3 text-sm text-ink">
          <input type="checkbox" checked={!value.plain} onChange={(e) => set({ plain: !e.target.checked })} className="h-4 w-4 accent-accent" />
          Show its picture
        </label>
      )}
    </>
  )
}

/** One article of the paper, to change or leave out. It takes the place of the settings while it is open. */
export function EditArticle({ article, edit, set, undo, saved, places, version, company, act, close }: { article: Article; edit: Edit | undefined; set: (part: Edit) => void; undo: () => void; saved: () => void; places: number; version: string; company: string; act: Act; close: () => void }) {
  const value: Article = { ...article, ...edit }
  const changed = isChanged(article, edit)
  const { id } = article
  const { busy, doing } = act

  return (
    <InView when={id}>
      <form
        aria-label="Change this article"
        onSubmit={async (e) => {
          e.preventDefault()
          const body = value.kind === 'brief' ? { action: 'brief', version, id, text: value.headline } : { action: 'report', version, id, headline: value.headline, standfirst: value.standfirst, text: value.text, forUs: value.forUs, plain: value.plain, place: value.place }
          if (await act.run('article', body, 'Saved. The page is laid out again.')) saved()
        }}
        className="space-y-4 rounded-xl border border-accent/40 bg-panel p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h4 className="text-sm font-medium text-ink">Change this article</h4>
            <p className="mt-0.5 text-xs text-dim">From <a href={article.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{article.publication}</a></p>
          </div>
          <button type="button" onClick={close} className={`${SECONDARY} shrink-0 px-3 py-1.5`}>Close</button>
        </div>
        {value.kind === 'report' ? (
          <ReportFields value={value} set={set} company={company} places={places} />
        ) : (
          <label className={LABEL}>
            In short
            <textarea value={value.headline} onChange={(e) => set({ headline: e.target.value })} rows={4} maxLength={500} required className={INPUT} />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !changed} className={changed ? PRIMARY : SECONDARY}>{busy && doing === 'article' ? 'Saving\u2026' : 'Save'}</button>
          {changed && <button type="button" onClick={undo} disabled={busy} className={SECONDARY}>Undo changes</button>}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (await act.run('out', { action: 'out', version, id, out: true }, 'Left out. The page is laid out again.')) {
                saved()
                close()
              }
            }}
            className={`${DELETE} px-4 py-2`}
          >
            {busy && doing === 'out' ? 'Leaving it out\u2026' : 'Leave it out'}
          </button>
        </div>
        <Note note={act.note} at="article" />
        {act.note?.bad && <Note note={act.note} at="out" />}
      </form>
    </InView>
  )
}
