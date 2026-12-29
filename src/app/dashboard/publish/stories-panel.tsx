import Link from 'next/link'
import { useState, type DragEvent, type KeyboardEvent } from 'react'
import type { StoryPictures } from '@/lib/newsletter'
import { uploadPicture } from '../components/upload-picture'
import { PRIMARY, SECONDARY, type Act } from './act'
import { InView, Note } from './note'

const LINK = 'py-1 text-sm disabled:opacity-50'
/** Narrower than this looks blurred across the email */
const MIN_WIDTH = 400

/** The stories in the order of the email. Each can be moved, and has room for one picture: draw it, upload one, or take it out */
export function StoriesPanel({ pictures, act, onUpdate }: { pictures: StoryPictures; act: Act; onUpdate: (at: string) => void }) {
  /** The story changed last, where updating the draft is offered */
  const [changed, setChanged] = useState<number | null>(null)
  /** A new picture pushes what is under it down when it arrives */
  const [arrived, setArrived] = useState(1)
  const [large, setLarge] = useState<number | null>(null)
  /** The story whose own picture is on its way */
  const [adding, setAdding] = useState<number | null>(null)
  const { busy, doing } = act
  /** The new order, shown while it is being saved */
  const [moved, setMoved] = useState<StoryPictures['stories'] | null>(null)
  const [from, setFrom] = useState(pictures)
  if (from !== pictures) {
    setFrom(pictures)
    setMoved(null)
  }
  const stories = moved ?? pictures.stories
  /** The story being dragged, and the gap it would land in: 0 is above the first */
  const [dragging, setDragging] = useState<number | null>(null)
  const [gap, setGap] = useState<number | null>(null)

  async function move(at: number, to: number) {
    if (busy || to === at || to < 0 || to >= stories.length) return
    const next = [...stories]
    const [story] = next.splice(at, 1)
    next.splice(to, 0, story)
    setMoved(next)
    const done = await act.run(`move-${story.id}`, { action: 'order', titles: next.map((s) => s.title) }, to === 0 ? 'This story now leads.' : `Now number ${to + 1}.`, `story-${story.id}`)
    if (done) setChanged(story.id)
    else setMoved(null)
  }

  function dragOver(e: DragEvent<HTMLLIElement>, i: number) {
    if (dragging === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const { top, height } = e.currentTarget.getBoundingClientRect()
    setGap(e.clientY < top + height / 2 ? i : i + 1)
  }

  function endDrag() {
    setDragging(null)
    setGap(null)
  }

  function drop(e: DragEvent) {
    if (dragging === null || gap === null) return
    e.preventDefault()
    endDrag()
    // Taking it out moves everything below it up by one
    move(dragging, gap > dragging ? gap - 1 : gap)
  }

  function press(e: KeyboardEvent, i: number) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    move(i, e.key === 'ArrowUp' ? i - 1 : i + 1)
  }

  async function rewriteOpening() {
    // The draft then has every change, so there is nothing left to say beside a story
    if (await act.run('opening', { action: 'opening' }, 'Done. Read the new subject line and opening before you send it.')) setChanged(null)
  }

  async function change(id: number, title: string, change: 'draw' | 'remove' | File) {
    const story = stories.findIndex((s) => s.id === id)
    const file = change instanceof File ? change : null
    if (file) setAdding(id)
    const done = await act.run(
      `story-${id}`,
      async () => ({ action: 'picture', story, title, change: file ? { photo: await uploadPicture(file, { minWidth: MIN_WIDTH, noTaller: true }) } : change }),
      file ? 'Picture added.' : change === 'draw' ? 'Drawn.' : 'Picture removed.',
    )
    setAdding(null)
    if (!done) return
    setChanged(id)
    // A new one is worth a proper look
    setLarge(change === 'remove' ? null : id)
  }

  const upload = (id: number, title: string, label: string) => (
    <label className={`${LINK} rounded text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${busy ? 'opacity-50' : 'cursor-pointer hover:text-ink'}`}>
      {adding === id ? 'Adding\u2026' : label}
      <input
        type="file"
        accept="image/*"
        disabled={busy}
        aria-label={`${label} for ${title}`}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) change(id, title, file)
        }}
      />
    </label>
  )

  const update = (at: string) => (
    <div className="space-y-3 rounded-lg bg-panel-alt p-3">
      <p className="text-sm text-ink">
        {act.note?.at === at && !act.note.bad && `${act.note.text} `}
        {at === 'stories' ? "Your draft doesn't have your latest changes to the stories yet." : "Your draft doesn't show this yet."} Updating it also replaces any changes made in Resend.
      </p>
      <button type="button" onClick={() => onUpdate(at)} disabled={busy} className={PRIMARY}>{busy && doing === at ? 'Updating\u2026' : 'Update the draft'}</button>
    </div>
  )

  return (
    <section aria-labelledby="stories-title" className="p-5">
      <h4 id="stories-title" className="text-sm font-medium text-ink">Stories and pictures</h4>
      <p className="mt-1 text-sm text-dim">In the order of the email. Drag a story by its handle to move it.</p>
      <p className="mt-1 text-sm text-dim">
        {pictures.on ? (
          'Each can have a picture, with three at most in an issue. Distill can draw one, or you can upload your own.'
        ) : (
          <>Pictures are off. <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Turn them on in Email settings</Link></>
        )}
      </p>
      {pictures.opening !== 'first' && (
        <div className="mt-3 space-y-3 rounded-lg bg-panel-alt p-3">
          <p className="text-sm text-ink">
            {pictures.opening === 'other' ? 'The subject line and opening were written with another story first.' : 'The subject line and opening were written again for the story that leads.'} Rewriting them also updates the draft, and replaces any changes made in Resend.
          </p>
          <button type="button" onClick={rewriteOpening} disabled={busy} className={pictures.opening === 'other' ? PRIMARY : SECONDARY}>{busy && doing === 'opening' ? 'Writing\u2026' : pictures.opening === 'other' ? 'Rewrite the opening' : 'Try another opening'}</button>
        </div>
      )}
      <div className="mt-3 empty:hidden"><Note note={act.note} at="opening" /></div>
      {pictures.stale && changed === null && <div className="mt-3">{update('stories')}</div>}
      <div className="mt-3 empty:hidden"><Note note={act.note} at="stories" /></div>
      <ol className="mt-2 divide-y divide-edge-dim" onDrop={drop}>
        {stories.map(({ id, title, picture, spare }, i) => {
          const at = `story-${id}`
          const drawing = busy && doing === at && !(pictures.stale && changed === id)
          const wide = large === id && picture !== null
          return (
            <li key={id} onDragOver={(e) => dragOver(e, i)} className={`relative flex items-start gap-x-2 py-4 ${dragging === i ? 'opacity-40' : ''}`}>
              {gap === i && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-px h-0.5 rounded bg-accent" />}
              {gap === stories.length && i === stories.length - 1 && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 rounded bg-accent" />}
              <button
                type="button"
                draggable={!busy}
                // Not disabled, which would lose the keyboard's place between moves
                aria-disabled={busy}
                aria-label={`Move “${title}”. Number ${i + 1} of ${stories.length}. Press the up or down arrow key.`}
                title="Drag to reorder"
                onKeyDown={(e) => press(e, i)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  // Firefox only drags something that carries data
                  e.dataTransfer.setData('text/plain', title)
                  const row = e.currentTarget.closest('li')
                  if (row) e.dataTransfer.setDragImage(row, 12, 24)
                  setDragging(i)
                }}
                onDragEnd={endDrag}
                className={`-ml-2 shrink-0 rounded-md px-2 py-1.5 text-muted hover:bg-panel-alt hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${busy ? 'cursor-default opacity-50' : 'cursor-grab active:cursor-grabbing'}`}
              >
                <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
                  {[2.5, 7.5, 12.5].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
                </svg>
              </button>
              <div className={`grid min-w-0 flex-1 items-start gap-3 ${wide || !pictures.on ? '' : 'grid-cols-[6.5rem_minmax(0,1fr)]'}`}>
                {!pictures.on ? null : picture ? (
                  <button
                    type="button"
                    onClick={() => setLarge(wide ? null : id)}
                    aria-expanded={wide}
                    aria-label={`${picture.alt || 'Picture'}. ${wide ? 'Show smaller' : 'Show larger'}`}
                    className={`block overflow-hidden rounded-lg border border-edge-dim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${wide ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- already the size the email uses */}
                    <img src={picture.src} alt="" onLoad={() => changed === id && setArrived((n) => n + 1)} className={`block w-full ${wide ? 'h-auto' : 'aspect-[9/5] bg-panel-alt object-contain'}`} />
                  </button>
                ) : (
                  <span aria-hidden="true" className={`flex aspect-[9/5] items-center justify-center rounded-lg border border-dashed border-muted/60 text-muted ${drawing ? 'animate-pulse bg-accent-wash motion-reduce:animate-none' : ''}`}>
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
                      <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
                      <circle cx="7" cy="8" r="1.25" />
                      <path d="M3 14.5l4.5-3.5 2.5 2 3.5-4 4 4.5" />
                    </svg>
                  </span>
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-sm text-ink">{title}</p>
                  {!pictures.on ? null : picture?.kind === 'product' ? (
                    <>
                      <p className="text-sm text-dim">Your product. <Link href="/dashboard/product-context#pages" className="text-accent hover:text-ink">Change it in Product Context</Link></p>
                      {upload(id, title, 'Upload another')}
                    </>
                  ) : spare ? (
                    <>
                      <p className="text-sm text-dim">It has a drawing, but the issue is full. Remove another to show it.</p>
                      {upload(id, title, 'Upload a picture')}
                    </>
                  ) : (
                    <div className="flex flex-wrap gap-x-4">
                      {picture?.kind !== 'photo' && <button type="button" disabled={busy} onClick={() => change(id, title, 'draw')} className={`${LINK} text-accent hover:text-ink`}>{drawing && adding !== id ? 'Working\u2026' : picture ? 'Try another' : 'Draw a picture'}</button>}
                      {upload(id, title, picture?.kind === 'photo' ? 'Change' : picture ? 'Upload' : 'Upload a picture')}
                      {picture && <button type="button" disabled={busy} onClick={() => change(id, title, 'remove')} className={`${LINK} text-dim hover:text-sig-high`}>Remove</button>}
                    </div>
                  )}
                  {pictures.stale && changed === id ? (
                    <>
                      <InView when={arrived}>{update(at)}</InView>
                      {act.note?.bad && <Note note={act.note} at={at} />}
                    </>
                  ) : (
                    <Note note={act.note} at={at} />
                  )}
                  {/* When a move worked, the note above says so */}
                  {act.note?.bad && <Note note={act.note} at={`move-${id}`} />}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
