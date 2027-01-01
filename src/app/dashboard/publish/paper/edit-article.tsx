'use client'

import type { Place } from '@/lib/paper/issue'
import { DELETE, FIELD, PRIMARY, SECONDARY, type Act } from '../act'
import { InView, Note } from '../note'
import type { Article, PlaceName, ReportArticle } from './proof'

/** What was typed and not saved yet */
export type Edit = Partial<Pick<ReportArticle, 'headline' | 'standfirst' | 'text' | 'forUs' | 'plain' | 'place'>> & {
  /** A picture that was just uploaded, by its id */
  photo?: string
}

/** One that isn't in the paper yet */
export const NEW = 'new'
export const blank: ReportArticle = { id: NEW, kind: 'report', headline: '', standfirst: '', text: '', forUs: '', plain: false, picture: null, credit: '', own: true, place: 'lead', url: '', publication: '', out: false }

export const isChanged = (article: Article, edit: Edit = {}) => Object.entries(edit).some(([part, value]) => article[part as keyof Article] !== value)

/** The article with what was typed since */
export const withEdit = (article: Article, edit: Edit = {}): Article => ({ ...article, ...edit })

function bodyOf(value: Article, photo: string | undefined, version: string) {
  const { id, headline } = value
  if (value.kind === 'brief') return { action: 'brief', version, id, text: headline }
  if (value.kind === 'note') return { action: 'note', version, id, headline, text: value.text }
  const { standfirst, text, forUs, plain, place } = value
  return id === NEW ? { action: 'add', version, headline, standfirst, text, place, photo } : { action: 'report', version, id, headline, standfirst, text, forUs, plain, place, photo }
}

/** What can be done with the article that is being changed in the paper below. saved: it is on its way into the paper, with this edit. places: where it can go, with this many stories. */
export function EditBar({ article, edit, set, undo, saved, places, version, act, close }: { article: Article; edit: Edit | undefined; set: (part: Edit) => void; undo: () => void; saved: (edit: Edit) => void; places: PlaceName[]; version: string; act: Act; close: () => void }) {
  const value = withEdit(article, edit)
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
          if (await act.run('article', bodyOf(value, edit?.photo, version), isNew ? 'It is in the paper.' : 'Saved. The page is laid out again.')) saved(edit ?? {})
        }}
        className="space-y-3"
      >
        <div>
          <h4 className="text-sm font-medium text-ink">{isNew ? 'Write your article in the paper below' : 'Type in the article below to change it'}</h4>
          <p className="mt-0.5 text-xs text-dim">{value.kind === 'report' && value.own ? 'In your own words' : !article.url ? article.publication : <>From <a href={article.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{article.publication}</a></>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !changed} className={changed ? PRIMARY : SECONDARY}>{busy && doing === 'article' ? 'Saving\u2026' : isNew ? 'Add it to the paper' : 'Save'}</button>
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
              {busy && doing === 'out' ? 'Leaving it out\u2026' : 'Leave it out'}
            </button>
          )}
          <button type="button" onClick={close} disabled={busy} className={SECONDARY}>Close</button>
          {value.kind === 'report' && (
            <select aria-label="Place" value={value.place} onChange={(e) => set({ place: e.target.value as Place })} disabled={busy} className={`${FIELD} min-w-0 max-w-full`}>
              {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          )}
        </div>
        {act.note?.bad && (['article', 'out'] as const).map((at) => <Note key={at} note={act.note} at={at} />)}
      </form>
    </InView>
  )
}
