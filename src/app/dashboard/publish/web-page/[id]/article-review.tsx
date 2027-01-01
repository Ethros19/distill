'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { ArticleView } from '@/lib/articles'
import type { IssueRow } from '@/lib/issues'
import type { Idea } from '@/lib/newsletter'
import { TAKE_MAX, takeTitle } from '@/lib/newsletter-page'
import type { Person } from '@/lib/people'
import type { SeriesOption } from '@/lib/series'
import type { StartChoices } from '@/lib/signal-topics'
import type { TopicWords } from '@/lib/topic-issue'
import { uploadPicture } from '../../../components/upload-picture'
import { DANGER, DELETE, PRIMARY, SECONDARY } from '../../act'
import { ArticleCanvas } from '../../article-canvas'
import { ArticleDetails } from '../../article-details'
import { Ask } from '../../ask'
import { CanvasPicture } from '../../canvas-picture'
import { CopyArticle } from '../../copy-article'
import { LastEdited } from '../../last-edited'
import { Note } from '../../note'
import { SaveFile } from '../../save-file'
import { post, useAct } from '../../use-act'
import { useKept } from '../../use-kept'
import { day } from '../../when'
import { ARTICLES_API, StartPanel } from '../start-panel'

/** As the server allows */
const HEADLINE_MAX = 200
const INTRO_MAX = 5000
const HEADING_MAX = 120
/** Narrower than this looks blurred across the email */
const PICTURE_MIN = 400

const wordsOf = ({ headline, preview, intro, story, nearby, moment, links, signoff }: TopicWords): TopicWords => ({ headline, preview, intro, story, nearby, moment, links, signoff })

const LINK = 'text-accent hover:text-ink disabled:opacity-50'
const PAGE_API = '/api/settings/newsletter-page'
/** What goes somewhere other than the article itself */
const ELSEWHERE: Record<string, string> = { publish: PAGE_API, remove: PAGE_API, headshot: '/api/settings/newsletter' }

/** An article, from its first words to readers. html: its page, ready to type on. row: how it stands on the web page, once it has a headline. leads: the next newsletter leads with it. posts: how many there are on LinkedIn for each newsletter. address: where the page is, when it is public. */
export function ArticleReview({ article, row, html, address, leads, series, posts, choices, ideas, people: team, you, pageAuthor }: { article: ArticleView; row: IssueRow | undefined; html: string; address: string | null; leads: boolean; series: SeriesOption[]; posts: number; choices: StartChoices; ideas: Idea[]; people: Person[]; you: string; pageAuthor: string }) {
  const { id, issue, written } = article
  const { take: savedTake, takeHeading: savedHeading, takeBy: savedBy } = article.take
  // A new one is from whoever is writing it, until they say otherwise. The key holds what is saved, so a take that was loaded from a file shows.
  const [{ take, by, heading }, setForm] = useKept(`take:${id}:${JSON.stringify([savedTake, savedHeading, savedBy?.id])}`, { take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  const [words, setWords] = useKept<TopicWords | null>(`words:${id}:${issue?.savedAt}`, issue && wordsOf(issue))
  const [name, setName] = useState('')
  const [asking, setAsking] = useState<'publish' | 'remove' | 'delete' | null>(null)
  const [again, setAgain] = useState(false)
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const act = useAct(
    (body) => {
      const elsewhere = 'action' in body ? ELSEWHERE[String(body.action)] : undefined
      // A headshot belongs to the person, and has their id
      return post(elsewhere ?? ARTICLES_API, { id, ...body })
    },
    () => {
      setAsking(null)
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
  const { busy, doing, note } = act

  const live = row?.state === 'live'
  const person = team.find((p) => p.id === by)
  const signed = person ? { name: person.name || name, photo: person.photo } : by && savedBy ? { name: savedBy.name, photo: null } : null
  const wordsUnsaved = issue !== null && JSON.stringify(words) !== JSON.stringify(wordsOf(issue))
  const takeUnsaved = take.trim() !== savedTake.trim() || (savedTake !== '' && heading.trim() !== savedHeading.trim()) || (savedTake !== '' && by !== (savedBy?.id ?? ''))
  const unsaved = takeUnsaved || wordsUnsaved
  const ask = (what: NonNullable<typeof asking>) => setAsking(asking === what ? null : what)
  const cancel = <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
  const newsletter = <Link href="/dashboard/publish/newsletter" className={LINK}>next newsletter</Link>

  /** Why it can't be saved as it is */
  const problem =
    !words?.headline.trim() ? 'Write a headline first.'
    : !words.story.trim() ? 'Write the story first.'
    : words.headline.length > HEADLINE_MAX ? `The headline is ${words.headline.length - HEADLINE_MAX} characters too long.`
    : words.intro.length > INTRO_MAX ? `The introduction is ${words.intro.length - INTRO_MAX} characters too long, counting links and formatting.`
    : heading.trim().length > HEADING_MAX ? `The heading of the take is ${heading.trim().length - HEADING_MAX} characters too long.`
    : take.trim().length > TAKE_MAX ? `The take is ${(take.trim().length - TAKE_MAX).toLocaleString('en')} characters too long, counting links and formatting.`
    : take.trim() && person && !person.name && !name.trim() ? 'Enter the name that readers see under the take.'
    : null

  function save() {
    const theTake = { action: 'take', take, heading, by: by ? { id: by, name } : null }
    const theWords = { action: 'words', words, was: issue?.savedAt }
    void act.run(
      'words',
      async () => {
        if (!takeUnsaved || !wordsUnsaved) return takeUnsaved ? theTake : theWords
        // The words go last. They make a new version, and the take doesn't need one.
        await post(ARTICLES_API, { id, ...theTake })
        return theWords
      },
      'Your changes are saved.',
    )
  }

  function undo() {
    setWords(issue && wordsOf(issue))
    setForm({ take: savedTake, by: savedBy?.id ?? (savedTake ? '' : you), heading: savedHeading })
  }

  /** The picture is saved by itself, as a new version of the article */
  const picture = (change: 'draw' | 'remove' | (() => Promise<object>), done: string) =>
    act.run('topic-picture', async () => ({ action: 'topic-picture', was: issue?.savedAt, change: typeof change === 'function' ? await change() : change }), done)

  async function lead() {
    if (await act.run('lead', { action: 'lead' }, 'It leads the next newsletter.')) router.push('/dashboard/publish/newsletter')
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{issue?.headline || 'Not written yet'}</h3>
          <p role="status" className="mt-3 max-w-2xl text-sm text-dim">
            {live ? (
              <><span className="font-medium text-ink">Published {day(row.date)}.</span> {address ? <a href={`${address}/${row.slug}`} target="_blank" rel="noreferrer" className={LINK}>See it on your web page</a> : <>Nobody can see it until <Link href="/dashboard/publish/web-page/setup" className={LINK}>your web page is public</Link>.</>}{leads && <> It also leads the {newsletter}.</>}</>
            ) : !written ? 'Write a headline and a story, then save them. After that you can publish it.' : (
              <><span className="font-medium text-ink">Draft.</span> Only your team can see it. {leads && (row?.removed ? <>It leads the {newsletter}, and stays off your web page unless you publish it.</> : <>It leads the {newsletter}, and is published with that email unless you publish it first.</>)}</>
            )}
          </p>
          <p className="mt-3 empty:hidden"><LastEdited last={row?.last} /></p>
        </div>
        <div className="space-y-3 lg:max-w-xl">
          <div className="flex flex-wrap gap-2 lg:justify-end">
            {!live && <button type="button" aria-expanded={asking === 'publish'} onClick={() => ask('publish')} disabled={busy || !written || unsaved} className={PRIMARY}>Publish</button>}
            {leads ? <Link href="/dashboard/publish/newsletter" className={SECONDARY}>Open its newsletter</Link> : <button type="button" onClick={lead} disabled={busy || !written || unsaved} title="The next newsletter leads with this article. Nothing is sent yet." className={SECONDARY}>{busy && doing === 'lead' ? 'Opening\u2026' : 'Use in a newsletter'}</button>}
            {written && <CopyArticle id={id} disabled={busy} />}
            {written && issue && words && <SaveFile words={words} topic={issue.topic} series={issue.series} take={take} takeHeading={heading} picture={issue.picture} disabled={busy} />}
            {live
              ? <button type="button" aria-expanded={asking === 'remove'} onClick={() => ask('remove')} disabled={busy} className={SECONDARY}>Unpublish</button>
              : <button type="button" aria-expanded={asking === 'delete'} onClick={() => ask('delete')} disabled={busy} className={`${DELETE} px-4 py-2`}>Delete</button>}
          </div>
          {asking === 'publish' && (
            <Ask question={address ? 'Publish it now? Anyone can read it on your web page. No email goes out.' : "Publish it now? Nobody sees it until your web page is public. No email goes out."}>
              <button type="button" onClick={() => act.run('page', { action: 'publish' }, `Published.${address ? ' That can take a minute to show.' : ''}`)} disabled={busy || unsaved} className={PRIMARY}>{busy && doing === 'page' ? 'Publishing\u2026' : 'Publish now'}</button>
              {cancel}
            </Ask>
          )}
          {asking === 'remove' && (
            <Ask question="Unpublish it? Links to it stop working, also those on LinkedIn.">
              <button type="button" onClick={() => act.run('page', { action: 'remove' }, 'Unpublished. That can take a minute or two to show.')} disabled={busy} className={DANGER}>Unpublish</button>
              {cancel}
            </Ask>
          )}
          {asking === 'delete' && (
            <Ask question="Delete this article, with its words and your take? You can't undo it.">
              <button
                type="button"
                onClick={async () => {
                  if (await act.run('page', { action: 'delete' }, 'Deleted.')) router.push('/dashboard/publish/web-page')
                }}
                disabled={busy}
                className={DANGER}
              >
                {busy && doing === 'page' ? 'Deleting\u2026' : 'Delete it'}
              </button>
              {cancel}
            </Ask>
          )}
          <Note note={note} at="page" />
          <Note note={note} at="lead" />
          {unsaved && <p className="text-sm text-ink lg:text-right">Save your changes to the article first.</p>}
        </div>
      </header>

      {again ? (
        <StartPanel choices={choices} ideas={ideas} series={series} due={null} article={{ id, topic: issue?.by === 'distill' && !issue.report ? issue.topic : '', series: issue?.series }} onDone={() => setAgain(false)} />
      ) : (
        <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm text-dim">
          {issue?.topic && issue.topic !== issue.headline && <span>Topic: <span className="font-medium text-ink">{issue.topic}</span></span>}
          <button type="button" onClick={() => setAgain(true)} disabled={busy || unsaved} className={LINK}>Start again from a topic, the trend report or a file</button>
        </p>
      )}

      {issue && words && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]">
          <ArticleCanvas
            html={html}
            words={{ ...words, take, takeHeading: heading }}
            set={({ take: newTake, takeHeading, ...patch }) => {
              if (newTake !== undefined || takeHeading !== undefined) setForm({ take: newTake ?? take, by, heading: takeHeading ?? heading })
              else setWords({ ...words, ...patch })
            }}
            signed={signed}
            takeTitle={takeTitle(signed?.name ?? pageAuthor)}
            picture={
              <CanvasPicture
                picture={issue.picture}
                off={busy}
                why={unsaved ? 'Save your changes first' : undefined}
                draw={issue.photo ? undefined : () => picture('draw', 'Drawn.')}
                change={(file) => picture(async () => ({ photo: await uploadPicture(file, { minWidth: PICTURE_MIN }), alt: '' }), 'Picture added. Describe it beside the page, for people who can\u2019t see it.')}
                remove={() => picture('remove', 'Picture removed.')}
              />
            }
            disabled={busy}
          >
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={save} disabled={!unsaved || busy || problem !== null} className={PRIMARY}>{busy && doing === 'words' ? 'Saving\u2026' : 'Save'}</button>
              {unsaved && <button type="button" onClick={undo} disabled={busy} className={SECONDARY}>Undo changes</button>}
              <p className={`text-sm ${problem && unsaved ? 'text-sig-high' : 'text-dim'}`}>{!unsaved ? 'Everything is saved. Click any words on the page to change them.' : (problem ?? 'Not saved yet.')}</p>
            </div>
            <Note note={note} at="words" />
            <Note note={note} at="topic-picture" />
          </ArticleCanvas>
          <ArticleDetails
            key={issue.savedAt}
            issue={issue}
            series={series}
            posts={posts}
            words={words}
            setWords={setWords}
            take={take}
            signer={{
              by,
              setBy: (id) => {
                setForm({ take, by: id, heading })
                setName('')
              },
              name,
              setName,
              people: team,
              pageAuthor,
              former: savedBy && !team.some((p) => p.id === savedBy.id) ? savedBy : null,
            }}
            changed={unsaved}
            act={act}
          />
        </div>
      )}
    </div>
  )
}
