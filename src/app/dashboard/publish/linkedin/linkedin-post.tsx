'use client'

import { useImperativeHandle, useRef, useState, type DragEvent, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import type { LinkedInPosts, Post, Posts } from '@/lib/linkedin-post'
import { dayLabel } from '@/lib/send-time'
import { Note, type NoteState } from '../note'
import { WhoToTag } from './who-to-tag'
import { FIGURE_MAX, LINE_MAX, POST_MAX, VOICES, type Voice } from '@/lib/linkedin-voice'

const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'
const MOVE = 'rounded-lg border border-edge px-3 py-1.5 font-medium hover:border-accent/40 hover:text-accent disabled:opacity-50'
const FIELD = 'mt-1 block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm font-normal text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60'
const ENDPOINT = '/api/settings/newsletter/linkedin'
const PLAIN = [
  { label: 'Black', color: '#141414' },
  { label: 'White', color: '#ffffff' },
]
const FEED = 'https://www.linkedin.com/feed/'

async function send(body: object): Promise<{ post?: Post; suggested?: number | null }> {
  const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("Distill couldn't be reached, so nothing was saved. Check your connection and try again.")
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
  return data
}

const edits = ({ text, image: { figure, line, color } }: Post) => ({ text, figure, line, color })
const same = (a: Post, b: Post | undefined) => b !== undefined && JSON.stringify(edits(a)) === JSON.stringify(edits(b))

/** The posts between this issue and the next, one for each posting day. Give it the newsletter as its key, since the posts belong to one. */
export function LinkedInPlan({ plan: saved, asCompany, ...rest }: LinkedInPosts & { asCompany: boolean }) {
  const { synthesisId, points, stories } = rest
  const dates = saved.map(({ date }) => date)
  /** id: stays with a post when it moves to another day */
  const [plan, setPlan] = useState(() => saved.map(({ suggested, posts }, id) => ({ id, suggested, posts })))
  const [voice, setVoice] = useState<Voice>('me')
  const [chosen, setChosen] = useState(() => Math.max(0, saved.findIndex(({ posts }) => !posts.me)))
  const [writing, setWriting] = useState(false)
  const [moving, setMoving] = useState(false)
  const [note, setNote] = useState<NoteState | null>(null)
  /** The post being dragged, and the gap it would land in: 0 is before the first */
  const [dragging, setDragging] = useState<number | null>(null)
  const [gap, setGap] = useState<number | null>(null)
  const editor = useRef<Editor>(null)
  const done = plan.filter(({ posts }) => posts[voice]).length
  const slot = plan.findIndex(({ id }) => id === chosen)
  const busy = writing || moving
  const dayOf = (n: number) => (dates[n] ? dayLabel(new Date(dates[n]), 'short') : `Post ${n + 1}`)

  async function move(from: number, to: number) {
    if (busy || to === from || to < 0 || to >= plan.length) return
    setNote(null)
    setMoving(true)
    try {
      // Changes are kept by place, so they are saved before the places change
      if ((await editor.current?.leave()) === false) return
      await send({ action: 'move', synthesisId, from, to })
      setPlan((all) => {
        const next = [...all]
        next.splice(to, 0, ...next.splice(from, 1))
        return next
      })
      setNote({ at: 'move', text: `Moved to ${dayOf(to)}.` })
    } catch (e) {
      setNote({ at: 'move', text: e instanceof Error ? e.message : 'Something went wrong. Try again.', bad: true })
    } finally {
      setMoving(false)
    }
  }

  function endDrag() {
    setDragging(null)
    setGap(null)
  }

  function drop(e: DragEvent) {
    if (dragging === null || gap === null) return
    e.preventDefault()
    endDrag()
    // Taking it out moves everything after it up by one
    void move(dragging, gap > dragging ? gap - 1 : gap)
  }

  return (
    <div className="space-y-4">
      {synthesisId && plan.length > 1 && (
        <div className="space-y-2">
          <div role="group" aria-label="Posts until the next issue" onDrop={drop} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {plan.map(({ id, suggested, posts }, n) => (
              <div
                key={id}
                draggable={points && !busy}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  // Firefox only drags something that carries data
                  e.dataTransfer.setData('text/plain', dayOf(n))
                  setDragging(n)
                }}
                onDragOver={(e) => {
                  if (dragging === null) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  const { left, width } = e.currentTarget.getBoundingClientRect()
                  setGap(e.clientX < left + width / 2 ? n : n + 1)
                }}
                onDragEnd={endDrag}
                className={`relative ${dragging === n ? 'opacity-40' : ''}`}
              >
                {dragging !== null && (gap === n || (gap === plan.length && n === plan.length - 1)) && <span aria-hidden="true" className={`pointer-events-none absolute inset-y-0 w-0.5 rounded bg-accent ${gap === n ? '-left-[5px]' : '-right-[5px]'}`} />}
                <button
                  type="button"
                  aria-pressed={slot === n}
                  disabled={busy}
                  // Another day's post replaces this one on the screen, so changes are saved first
                  onClick={async () => {
                    if ((await editor.current?.leave()) === false) return
                    setNote(null)
                    setChosen(id)
                  }}
                  className={`flex h-full w-full flex-col rounded-lg border px-3 py-2 text-left text-sm disabled:opacity-60 ${slot === n ? 'border-accent bg-accent/10 text-ink' : 'border-edge bg-panel text-dim hover:border-accent/40 hover:text-ink'}`}
                >
                  <span className="block font-medium">{dayOf(n)}</span>
                  {points && <span className="line-clamp-2 text-xs">{posts[voice]?.title ?? stories[(posts[voice]?.story || suggested || 0) - 1]}</span>}
                  <span className={`block text-xs ${posts[voice] ? 'text-accent' : 'text-muted'}`}>{posts[voice] ? 'Written' : 'Not written yet'}</span>
                </button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p className="text-sm text-dim">{done} of {plan.length} posts written for this article.</p>
            {points && (
              <div role="group" aria-label={`Move the post for ${dayOf(slot)}`} className="flex flex-wrap items-center gap-2 text-sm text-dim">
                <span className="sm:hidden">Move {dayOf(slot)}:</span>
                <span className="hidden sm:inline">Drag to re-order, or move {dayOf(slot)}:</span>
                <button type="button" onClick={() => move(slot, slot - 1)} disabled={busy || slot === 0} className={MOVE}>Earlier</button>
                <button type="button" onClick={() => move(slot, slot + 1)} disabled={busy || slot === plan.length - 1} className={MOVE}>Later</button>
              </div>
            )}
          </div>
          <Note note={note} at="move" />
          {points && stories.length < plan.length && <p className="text-sm text-ink">The article has {stories.length === 1 ? '1 section' : `${stories.length} sections`} for {plan.length} posts, so some are about the same thing. Add headings to the article to give each post its own.</p>}
        </div>
      )}
      <LinkedInPost
        key={chosen}
        ref={editor}
        {...rest}
        slot={slot}
        suggested={plan[slot].suggested}
        posts={plan[slot].posts}
        others={plan.flatMap(({ posts }, n) => (n !== slot && posts[voice]?.story) || [])}
        onKept={(change) => setPlan((all) => all.map((one) => (one.id === chosen ? { ...one, posts: { ...one.posts, ...change } } : one)))}
        voice={voice}
        setVoice={setVoice}
        writing={writing}
        setWriting={setWriting}
        asCompany={asCompany}
      />
    </div>
  )
}

interface Editor {
  /** False when there are changes that couldn't be saved */
  leave: () => Promise<boolean>
}

/** others: the stories that the other posts in this voice are about. onKept: told what was saved. */
function LinkedInPost({ ref, synthesisId, stories, cut, points, suggested: savedSuggestion, slot, posts: saved, others, onKept, voice, setVoice, writing, setWriting, comments, issueLink, series, companyName, companyPage, brandColor, asCompany }: Omit<LinkedInPosts, 'plan'> & {
  ref: Ref<Editor>
  slot: number
  suggested: number | null
  posts: Posts
  others: number[]
  onKept: (change: Posts) => void
  voice: Voice
  setVoice: (voice: Voice) => void
  writing: boolean
  setWriting: (writing: boolean) => void
  asCompany: boolean
}) {
  const router = useRouter()
  const [posts, setPosts] = useState(saved)
  const [kept, setKept] = useState(saved)
  const [suggested, setSuggested] = useState(savedSuggestion)
  /** The story chosen for the next post, when it isn't the one being shown */
  const [choice, setChoice] = useState<number | null>(null)
  /** Changes when the saved picture does, so the browser fetches it again */
  const [drawn, setDrawn] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [note, setNote] = useState<NoteState | null>(null)
  const fail = (at: string, e: unknown, otherwise = 'Something went wrong. Try again.') => setNote({ at, text: e instanceof Error ? e.message : otherwise, bad: true })

  const post = posts[voice]
  const name = companyName ?? 'the company'
  const open = voice === 'company' && companyPage ? companyPage : FEED
  const story = choice ?? (post?.story || suggested)
  const product = post ? comments[post.story - 1] : null
  const comment = post ? [issueLink?.comment, product].filter(Boolean).join('\n\n') : ''
  const over = post ? post.text.length - POST_MAX : 0

  function clear() {
    setNote(null)
    setConfirming(false)
  }

  /** at: where the person did it, which is where they are told how it went. The same goes for keep(). */
  async function write(at: string) {
    clear()
    setWriting(true)
    try {
      const answer = await send({ action: 'write', voice, slot, ...(story ? { choice: { synthesisId, story } } : {}) })
      const written = answer.post!
      setPosts((all) => ({ ...all, [voice]: written }))
      setKept((all) => ({ ...all, [voice]: written }))
      onKept({ [voice]: written })
      if (slot === 0 && !points) setSuggested(answer.suggested ?? null)
      setChoice(null)
      setDrawn((n) => n + 1)
      router.refresh()
    } catch (e) {
      fail(at, e)
    } finally {
      setWriting(false)
    }
  }

  const change = (part: Partial<Post>) => post && setPosts((all) => ({ ...all, [voice]: { ...post, ...part } }))

  /** False when there were changes and they couldn't be saved */
  async function keep(at: string, changed?: Post): Promise<boolean> {
    const post = changed ?? posts[voice]
    if (!post || same(post, kept[voice])) return true
    try {
      await send({ action: 'edit', voice, slot, synthesisId, title: post.title, ...edits(post) })
      setKept((all) => ({ ...all, [voice]: post }))
      onKept({ [voice]: post })
      setDrawn((n) => n + 1)
      setNote(null)
      return true
    } catch (e) {
      fail(at, e, "Your changes weren't saved. Try again.")
      return false
    }
  }

  /** Dragging in the colour picker gives many colours a second, so only the one they stop on is saved */
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined)
  function recolor(color: string | undefined) {
    if (!post) return
    const next = { ...post, image: { ...post.image, color } }
    change({ image: next.image })
    clearTimeout(waiting.current)
    waiting.current = setTimeout(() => keep('image', next), 400)
  }

  useImperativeHandle(ref, () => ({
    leave: () => {
      clearTimeout(waiting.current)
      return keep('text')
    },
  }))

  /** The picture is drawn from what is saved, so a change just typed has to be saved first */
  async function download() {
    if (!(await keep('image'))) return
    const link = document.createElement('a')
    link.href = `${ENDPOINT}?voice=${voice}&slot=${slot}&v=${Date.now()}`
    link.download = 'linkedin-post.png'
    link.click()
  }

  async function copy() {
    if (!post) return
    clear()
    try {
      await navigator.clipboard.writeText(post.text)
    } catch {
      setNote({ at: 'post', text: "Your browser didn't allow copying. Select the text and copy it yourself.", bad: true })
      return
    }
    window.open(open, '_blank', 'noopener')
    setNote({ at: 'post', text: `Copied. Start a post on LinkedIn, paste it in and add the image.${post.tags?.length ? ' Then add the tags listed under Who to tag.' : ''}` })
  }

  async function copyComment() {
    if (!comment) return
    clear()
    try {
      await navigator.clipboard.writeText(comment)
      setNote({ at: 'comment', text: 'Copied. Once your post is up, paste this as the first comment.' })
    } catch {
      setNote({ at: 'comment', text: "Your browser didn't allow copying. Select the text and copy it yourself.", bad: true })
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-edge bg-panel p-5">
      {asCompany && <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-medium text-ink">Who is it from?</p>
        <div role="group" aria-label="Who the post is from" className="flex rounded-lg border border-edge p-0.5">
          {VOICES.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={voice === v}
              disabled={writing}
              onClick={() => {
                clear()
                setChoice(null)
                setVoice(v)
              }}
              className={`rounded-md px-3 py-1.5 text-sm ${voice === v ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}
            >
              {v === 'me' ? 'From me' : `From ${name}`}
            </button>
          ))}
        </div>
      </div>}

      {!synthesisId && <p className="text-sm text-dim">There isn&apos;t a newsletter yet. The next synthesis that starts an issue writes one.</p>}
      {synthesisId && (
        <label className="block text-xs font-medium text-dim">
          {points ? 'Point' : 'Story'}
          <select
            value={story ?? ''}
            disabled={writing}
            onChange={(e) => {
              clear()
              setChoice(e.target.value ? Number(e.target.value) : null)
            }}
            className={FIELD}
          >
            {!suggested && !post && <option value="">{others.length > 0 ? 'Suggest the strongest one left' : 'Suggest the strongest one'}</option>}
            {stories.map((title, i) =>
              // One that was cut only shows while there is a post about it
              cut.includes(i + 1) && post?.story !== i + 1 ? null : <option key={i} value={i + 1}>{`${points ? `${i + 1}. ` : suggested === i + 1 ? 'Suggested: ' : ''}${title}${others.includes(i + 1) ? ' (has a post)' : ''}`}</option>,
            )}
          </select>
          {points && post?.story === 0 && <span className="mt-1 block text-sm font-normal text-ink">The point this post was written from has a new heading, or was taken out of the issue.</span>}
          {post && story === post.story && cut.includes(post.story) && <span className="mt-1 block text-sm font-normal text-ink">This story was cut from the newsletter. Choose another one to write about.</span>}
        </label>
      )}
      {synthesisId && !post && (
        <button type="button" onClick={() => write('story')} disabled={writing} className={PRIMARY}>{writing ? 'Writing\u2026' : 'Write post'}</button>
      )}
      <Note note={note} at="story" />

      {post && (
        <>
          {choice !== null && choice !== post.story && !confirming && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-panel-alt p-4">
              <p className="text-sm text-ink">The post below is still about the other {points ? 'point' : 'story'}. Writing a new one replaces it, including your changes.</p>
              <button type="button" onClick={() => write('story')} disabled={writing} className={PRIMARY}>{writing ? 'Writing\u2026' : `Write about this ${points ? 'point' : 'story'}`}</button>
            </div>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="space-y-4">
              <div>
                <textarea
                  aria-label="Post text"
                  rows={16}
                  value={post.text}
                  disabled={writing}
                  onChange={(e) => change({ text: e.target.value })}
                  onBlur={() => keep('text')}
                  className="block w-full rounded-lg border border-edge bg-canvas px-4 py-3 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                />
                <p className={`mt-1 text-xs ${over > 0 ? 'text-sig-high' : 'text-muted'}`}>
                  {post.text.length.toLocaleString('en-GB')} of {POST_MAX.toLocaleString('en-GB')} characters{over > 0 ? `. Cut ${over.toLocaleString('en-GB')} to fit LinkedIn's limit.` : ''}
                </p>
                <Note note={note} at="text" />
              </div>

              {post.tags && post.tags.length > 0 && <WhoToTag tags={post.tags} text={post.text} />}

              {post.sources.length > 0 && (
                <div className="text-sm">
                  <p className="text-dim">Sources, if you want to add a link to the post or the first comment:</p>
                  <ul className="mt-1 space-y-1">
                    {post.sources.map((s) => (
                      <li key={s.url} className="break-all">
                        <a href={s.url} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">{s.url}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(comment || issueLink || post.linked) && (
                <div className="space-y-2 rounded-lg bg-panel-alt p-4 text-sm">
                  <p className="font-medium text-ink">First comment</p>
                  {(issueLink || post.linked) && (
                    <p className="text-dim" suppressHydrationWarning>
                      {post.linked && 'The post says that the link to the whole article is here. '}
                      {issueLink?.comment
                        ? <>Add this right after you post.{issueLink.from && ` The issue goes on your web page on ${dayLabel(new Date(issueLink.from))}, so post after that.`}</>
                        : issueLink ? 'It shows once the issue has been sent, scheduled or published.' : "But the issue isn't on your web page, so there is nothing to link to. Take that sentence out, or write a new version."}
                    </p>
                  )}
                  {product && <p className="text-dim">Your product answers this story. The post doesn&apos;t mention it, so you can {issueLink ? 'leave that part out' : 'add this under it if you want to'}.</p>}
                  {comment && <p className="whitespace-pre-line break-words text-ink">{comment}</p>}
                  {comment && <button type="button" onClick={copyComment} className={SECONDARY}>Copy comment</button>}
                  <Note note={note} at="comment" />
                </div>
              )}
            </div>
            <div className="space-y-3">
              <p className="text-xs font-medium text-dim">Suggested image</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- private, and drawn on request */}
              <img
                src={`${ENDPOINT}?voice=${voice}&slot=${slot}&v=${drawn}`}
                alt={`Card that says: ${[post.image.figure, post.image.line].filter(Boolean).join(' ')}`}
                width={1080}
                height={1350}
                className="block h-auto w-full max-w-72 rounded-lg border border-edge bg-panel-alt text-xs text-dim"
              />
              <div role="group" aria-label="Image colour">
                <p className="text-xs font-medium text-dim">Colour</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {[{ label: series ? `Colour of ${series}` : 'Brand colour', color: undefined }, ...PLAIN].map(({ label, color }) => (
                    <button
                      key={label}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={post.image.color === color}
                      disabled={writing}
                      onClick={() => recolor(color)}
                      style={{ backgroundColor: color ?? brandColor }}
                      className={`h-8 w-8 rounded-full border border-edge ${post.image.color === color ? 'ring-2 ring-accent ring-offset-2 ring-offset-panel' : ''}`}
                    />
                  ))}
                  <label className="ml-1 flex items-center gap-2 text-xs text-dim">
                    <input type="color" value={post.image.color ?? brandColor} disabled={writing} onChange={(e) => recolor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-edge bg-canvas p-1" />
                    Any colour
                  </label>
                </div>
              </div>
              <label className="block text-xs font-medium text-dim">
                Large text
                <input value={post.image.figure} maxLength={FIGURE_MAX} disabled={writing} onChange={(e) => change({ image: { ...post.image, figure: e.target.value } })} onBlur={() => keep('image')} className={FIELD} />
              </label>
              <label className="block text-xs font-medium text-dim">
                Message
                <textarea rows={3} value={post.image.line} maxLength={LINE_MAX} disabled={writing} onChange={(e) => change({ image: { ...post.image, line: e.target.value } })} onBlur={() => keep('image')} className={FIELD} />
              </label>
              <button type="button" onClick={download} disabled={writing} className={SECONDARY}>Download image</button>
              <Note note={note} at="image" />
              {post.image.photo && <p className="text-sm text-dim"><span className="font-medium text-ink">Or use your own photo:</span> {post.image.photo}</p>}
            </div>
          </div>

          {confirming ? (
            <div className="space-y-3 rounded-lg bg-panel-alt p-4">
              <p className="text-sm text-ink">Write a new version? It replaces this one, including your changes.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => write('post')} className={PRIMARY}>Write a new one</button>
                <button type="button" onClick={() => setConfirming(false)} className={SECONDARY}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copy} disabled={writing || over > 0 || !post.text.trim()} className={PRIMARY}>Copy and open LinkedIn</button>
              <button type="button" onClick={() => setConfirming(true)} disabled={writing || (story !== null && cut.includes(story))} className={SECONDARY}>{writing ? 'Writing\u2026' : 'Write a new version'}</button>
            </div>
          )}
          <Note note={note} at="post" />
        </>
      )}
    </div>
  )
}
