import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import type { ArticleView } from '@/lib/articles'
import { FIRST_NAME_TYPED } from '@/lib/newsletter-page'
import type { SeriesOption } from '@/lib/series'
import { blocksOf, type TopicWords } from '@/lib/topic-issue'
import { FIELD, SECONDARY, type Act } from './act'
import { Note } from './note'
import { SeriesChoice } from './series-choice'
import { TakeSigner, type Signer } from './take-signer'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 p-5">
      <h4 className="text-sm font-medium text-ink">{title}</h4>
      {children}
    </section>
  )
}

/** What belongs to an article and isn't typed on its page */
export function ArticleDetails({ issue, series, posts, words, setWords, take, signer, changed, act }: {
  issue: NonNullable<ArticleView['issue']>
  /** Those it could belong to */
  series: SeriesOption[]
  /** How many LinkedIn posts there are for each newsletter */
  posts: number
  words: TopicWords
  setWords: (words: TopicWords) => void
  take: string
  signer: Signer
  /** Something isn't saved yet */
  changed: boolean
  act: Act
}) {
  const { busy, run } = act
  const [alt, setAlt] = useState(issue.photoAlt ?? '')
  const told = issue.sources.filter((s) => !s.link)
  const thin = told.filter((s) => !s.full)
  const headings = [words.story, words.nearby].flatMap(blocksOf).filter(({ title }) => title).length
  const few = words.story.trim() !== '' && headings < posts

  return (
    <div className="divide-y divide-edge rounded-xl border border-edge bg-panel">
      {(few || issue.check.length > 0) && (
        <Part title="Before you publish">
          {few && (
            <div role="status" className="rounded-lg bg-sig-high/10 px-4 py-3 text-sm text-ink">
              <p className="font-medium">{headings === 0 ? 'No sections' : headings === 1 ? '1 section' : `${headings} sections`} for {posts} LinkedIn posts</p>
              <p className="mt-1 text-dim">Each heading in the story, and in the one closer to home, is a section. Some posts will be about the same thing. To give each its own, add {posts - headings === 1 ? '1 more heading' : `${posts - headings} more headings`}.</p>
            </div>
          )}
          {issue.check.length > 0 && (
            <div className="rounded-lg bg-sig-high/10 px-4 py-3 text-sm text-ink">
              <p className="font-medium">Check these against the source</p>
              <p className="mt-1 text-dim">Distill couldn&apos;t find them in the articles it read.</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{issue.check.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          )}
        </Part>
      )}
      {series.length > 0 && (
        <div className="space-y-2 p-5">
          <SeriesChoice id="issue-series" series={series} value={issue.series ?? null} busy={busy || changed} onChange={(to) => run('series', { action: 'series', series: to, was: issue.savedAt }, 'Changed.')} help={changed ? 'Save your changes before you change the series.' : 'Its icon and name show above the headline, and on LinkedIn pictures.'} />
          <Note note={act.note} at="series" />
        </div>
      )}
      <Part title="In an inbox">
        <label className="block text-xs font-medium text-dim">
          <span className="mb-1 block">Inbox preview</span>
          <textarea rows={2} maxLength={200} value={words.preview} disabled={busy} onChange={(e) => setWords({ ...words, preview: e.target.value })} className={`${FIELD} field-sizing-content block w-full font-normal leading-relaxed`} />
          <span className="mt-1 block font-normal">What an inbox shows after the subject, when you email it. The headline is in the subject.</span>
        </label>
      </Part>
      <Part title="Personal take">
        <TakeSigner {...signer} act={act} />
        {take.search(FIRST_NAME_TYPED) >= 0 && <p className="text-sm text-dim">In the email, each reader sees their own first name. Without one, and on the web page, it says &ldquo;there&rdquo;, as in &ldquo;Hi there&rdquo;.</p>}
        {!take.trim() && issue.questions.length > 0 && (
          <div className="rounded-lg bg-panel-alt px-4 py-3 text-sm text-ink">
            <p className="font-medium">To get you started</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-dim">{issue.questions.map((q) => <li key={q}>{q}</li>)}</ul>
          </div>
        )}
        <Note note={act.note} at="take" />
      </Part>
      {issue.photo && (
        <Part title="Picture under the opening">
          <label className="block text-xs font-medium text-dim">
            What it shows, for people who can&apos;t see it
            <input value={alt} maxLength={300} disabled={busy} onChange={(e) => setAlt(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
          </label>
          {alt.trim() !== (issue.photoAlt ?? '') && <button type="button" disabled={busy || changed} onClick={() => run('picture-alt', { action: 'topic-picture', was: issue.savedAt, change: { photo: issue.photo, alt } }, 'Description saved.')} className={SECONDARY}>Save description</button>}
          {changed && alt.trim() !== (issue.photoAlt ?? '') && <p className="text-xs text-dim">Save your other changes first.</p>}
          <Note note={act.note} at="picture-alt" />
        </Part>
      )}
      {told.length > 0 && (
        <Part title="Written from">
          <ul className="space-y-1 text-sm text-dim">
            {told.map((s) => (
              <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{s.title || s.label}</a> ({s.label}{s.full ? '' : ', summary only'})</li>
            ))}
          </ul>
          {thin.length > 0 && <p className="text-sm text-dim">Distill could only read a short summary of {told.length === 1 ? 'it' : thin.length === told.length ? 'each of them' : thin.length === 1 ? 'one of them' : `${thin.length} of them`}. For a deeper story, copy the full article, go to <Link href="/dashboard" className="text-accent hover:text-ink">the front page</Link>, choose Add Feedback and paste it as a news article, with its link. Then start this article again from its topic.</p>}
        </Part>
      )}
    </div>
  )
}
