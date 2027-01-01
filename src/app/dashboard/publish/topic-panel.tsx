import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import type { ArticleView } from '@/lib/articles'
import type { SeriesOption } from '@/lib/series'
import { blocksOf, type TopicWords } from '@/lib/topic-issue'
import { RichTextEditor } from '../components/rich-text-editor'
import { uploadPicture } from '../components/upload-picture'
import { FIELD, PRIMARY, SECONDARY, type Act } from './act'
import { Note } from './note'
import { SeriesChoice } from './series-choice'

const LINK = 'py-1 text-sm disabled:opacity-50'
/** Narrower than this looks blurred across the email */
const MIN_WIDTH = 400

export const wordsOf = ({ headline, preview, intro, story, nearby, moment, links, signoff }: TopicWords): TopicWords => ({ headline, preview, intro, story, nearby, moment, links, signoff })

/** One part of the article. Those that seldom change start closed. */
function Part({ title, note, open = false, children }: { title: string; note?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group p-5">
      <summary className="flex cursor-pointer list-none items-baseline justify-between gap-4 text-sm [&::-webkit-details-marker]:hidden">
        <span className="font-medium text-ink"><span aria-hidden="true" className="mr-2 inline-block text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none">&rsaquo;</span>{title}</span>
        {note && <span className="shrink-0 text-dim">{note}</span>}
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  )
}

/** The words of an article, in the order readers get them. children: the take, which comes after the story. */
export function TopicPanel({ issue, series, posts, words, setWords, changed, act, children }: {
  issue: NonNullable<ArticleView['issue']>
  /** Those it could belong to */
  series: SeriesOption[]
  /** How many LinkedIn posts there are for each newsletter */
  posts: number
  words: TopicWords
  setWords: (words: TopicWords) => void
  changed: boolean
  act: Act
  children: ReactNode
}) {
  const { busy, doing, run } = act
  const [adding, setAdding] = useState(false)
  const [alt, setAlt] = useState(issue.photoAlt ?? '')
  const set = (patch: Partial<TopicWords>) => setWords({ ...words, ...patch })
  const told = issue.sources.filter((s) => !s.link)
  const headings = [words.story, words.nearby].flatMap(blocksOf).filter(({ title }) => title).length
  const few = words.story.trim() !== '' && headings < posts
  const thin = told.filter((s) => !s.full)

  /** The picture is saved by itself, so words that aren't saved yet stay as they are */
  async function picture(change: 'draw' | 'remove' | File) {
    if (change instanceof File) setAdding(true)
    await run(
      'topic-picture',
      async () => ({ action: 'topic-picture', was: issue.savedAt, change: change instanceof File ? { photo: await uploadPicture(change, { minWidth: MIN_WIDTH }), alt: '' } : change }),
      change === 'draw' ? 'Drawn.' : change === 'remove' ? 'Picture removed.' : 'Picture added. Describe it for people who can\u2019t see it.',
    )
    setAdding(false)
  }

  const box = (label: string, part: 'headline' | 'preview' | 'intro', rows: number, max: number, hint?: string) => (
    <label className="block text-xs font-medium text-dim">
      <span className="mb-1 block">{label}</span>
      <textarea rows={rows} maxLength={max} value={words[part]} disabled={busy} onChange={(e) => set({ [part]: e.target.value })} className={`${FIELD} field-sizing-content block w-full font-normal leading-relaxed`} />
      {hint && <span className="mt-1 block font-normal">{hint}</span>}
    </label>
  )

  const text = (part: 'story' | 'nearby' | 'moment' | 'links' | 'signoff', label: string, help: string, placeholder = '') => (
    <>
      <p id={`${part}-help`} className="text-sm text-dim">{help}</p>
      <span id={`${part}-label`} className="sr-only">{label}</span>
      <RichTextEditor compact labelledBy={`${part}-label`} describedBy={`${part}-help`} value={words[part]} onChange={(value) => set({ [part]: value })} disabled={busy} placeholder={placeholder} />
    </>
  )
  const filled = (part: keyof TopicWords) => (words[part].trim() ? undefined : 'Empty, so left out')

  return (
    <>
      {series.length > 0 && (
        <div className="space-y-2 p-5">
          <SeriesChoice id="issue-series" series={series} value={issue.series ?? null} busy={busy || changed} onChange={(to) => run('series', { action: 'series', series: to, was: issue.savedAt }, 'Changed.')} help={changed ? 'Save your changes before you change the series.' : 'Its icon and name show above the headline, on your web page and on LinkedIn pictures.'} />
          <Note note={act.note} at="series" />
        </div>
      )}
      <Part title="Opening" open>
        {box('Headline', 'headline', 1, 200, 'Also the subject, when you email it.')}
        {box('Inbox preview', 'preview', 1, 200, 'What an inbox shows after the subject, when you email it.')}
        {box('Introduction', 'intro', 3, 2000, 'In an email, each reader is greeted by name in front of it.')}
        <div className="space-y-2">
          <p className="text-xs font-medium text-dim">Picture under the opening</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- already the size the email uses */}
          {issue.picture && <img src={issue.picture.src} alt={issue.picture.alt} className="block w-full rounded-lg border border-edge-dim" />}
          <div className="flex flex-wrap gap-x-4">
            {!issue.photo && <button type="button" disabled={busy || changed} onClick={() => picture('draw')} className={`${LINK} text-accent hover:text-ink`}>{busy && doing === 'topic-picture' && !adding ? 'Working\u2026' : issue.picture ? 'Try another' : 'Draw a picture'}</button>}
            <label className={`${LINK} rounded text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${busy || changed ? 'opacity-50' : 'cursor-pointer hover:text-ink'}`}>
              {adding ? 'Adding\u2026' : issue.photo ? 'Change' : 'Upload'}
              <input
                type="file"
                accept="image/*"
                disabled={busy || changed}
                aria-label="Upload a picture for under the opening"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) picture(file)
                }}
              />
            </label>
            {issue.picture && <button type="button" disabled={busy || changed} onClick={() => picture('remove')} className={`${LINK} text-dim hover:text-sig-high`}>Remove</button>}
          </div>
          {changed && <p className="text-xs text-dim">Save your changes before you change the picture.</p>}
          {issue.photo && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 flex-1 basis-40 text-xs font-medium text-dim">
                What it shows, for people who can&apos;t see it
                <input value={alt} maxLength={300} disabled={busy} onChange={(e) => setAlt(e.target.value)} className={`${FIELD} mt-1 block w-full font-normal`} />
              </label>
              {alt.trim() !== (issue.photoAlt ?? '') && <button type="button" disabled={busy || changed} onClick={() => run('topic-picture', { action: 'topic-picture', was: issue.savedAt, change: { photo: issue.photo, alt } }, 'Description saved.')} className={SECONDARY}>Save description</button>}
            </div>
          )}
          <Note note={act.note} at="topic-picture" />
        </div>
      </Part>

      <Part title="The story" open>
        {issue.check.length > 0 && (
          <div className="rounded-lg bg-sig-high/10 px-4 py-3 text-sm text-ink">
            <p className="font-medium">Check these against the source</p>
            <p className="mt-1 text-dim">Distill couldn&apos;t find them in the articles it read.</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">{issue.check.map((c) => <li key={c}>{c}</li>)}</ul>
          </div>
        )}
        {text('story', 'The story', `Each heading starts a new section, and each LinkedIn post is about one. ${headings === 1 ? 'There is 1 now' : `There are ${headings} now`}${words.nearby.trim() ? ', with the one closer to home' : ''}.`)}
        {few && (
          <div role="status" className="rounded-lg bg-sig-high/10 px-4 py-3 text-sm text-ink">
            <p className="font-medium">{headings === 0 ? 'No sections' : headings === 1 ? '1 section' : `${headings} sections`} for {posts} LinkedIn posts</p>
            <p className="mt-1 text-dim">Some posts will be about the same thing. To give each its own, add {posts - headings === 1 ? '1 more heading' : `${posts - headings} more headings`}.</p>
          </div>
        )}
        {told.length > 0 && (
          <div className="text-sm text-dim">
            <p>Written from:</p>
            <ul className="mt-1 space-y-1">
              {told.map((s) => (
                <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{s.title || s.label}</a> ({s.label}{s.full ? '' : ', summary only'})</li>
              ))}
            </ul>
            {thin.length > 0 && <p className="mt-2">Distill could only read a short summary of {told.length === 1 ? 'it' : thin.length === told.length ? 'each of them' : thin.length === 1 ? 'one of them' : `${thin.length} of them`}. For a deeper story, copy the full article, go to <Link href="/dashboard" className="text-accent hover:text-ink">the front page</Link>, choose Add Feedback and paste it as a news article, with its link. Then start this article again from its topic.</p>}
          </div>
        )}
      </Part>

      {children}

      <Part title="Closer to home" note={filled('nearby')}>
        {text('nearby', 'Closer to home', 'A second story, from your readers\u2019 own industry. Leave it empty when there isn\u2019t a good one.')}
      </Part>
      <Part title="One human moment" note={filled('moment') ?? 'Yours'} open={!words.moment.trim()}>
        {text('moment', 'One human moment', 'Something you saw, read or did lately that has nothing to do with the news. Only you can write this, so Distill doesn\u2019t try. Start with a heading.', 'What did you see lately that made you stop?')}
      </Part>
      <Part title="Also worth a click" note={filled('links')}>
        {text('links', 'Also worth a click', 'A few links on other subjects. Say so when an article is sponsored.')}
      </Part>
      <Part title="Sign-off" note={filled('signoff')} open={!words.signoff.trim()}>
        {text('signoff', 'Sign-off', 'How you say goodbye, and who it is from. Distill puts the same words in next time.', 'Thanks for reading. Reply and tell me what you think.')}
      </Part>

      <div className="sticky bottom-14 z-10 space-y-3 rounded-b-xl border-t border-edge bg-panel p-5 sm:bottom-11">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => run('words', { action: 'words', words, was: issue.savedAt }, 'Your changes are saved.')} disabled={!changed || busy || !words.headline.trim() || !words.story.trim()} className={PRIMARY}>{busy && doing === 'words' ? 'Saving\u2026' : 'Save'}</button>
          {changed && <button type="button" onClick={() => setWords(wordsOf(issue))} disabled={busy} className={SECONDARY}>Undo changes</button>}
          <p className="text-xs text-dim">{changed ? 'Not saved yet.' : 'Everything is saved.'}</p>
        </div>
        <Note note={act.note} at="words" />
      </div>
    </>
  )
}
