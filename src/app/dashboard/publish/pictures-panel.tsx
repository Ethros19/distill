import Link from 'next/link'
import { useState } from 'react'
import type { StoryPictures } from '@/lib/newsletter'
import { uploadPicture } from '../components/upload-picture'
import { PRIMARY, type Act } from './act'
import { InView, Note } from './note'

const LINK = 'py-1 text-sm disabled:opacity-50'
/** Narrower than this looks blurred across the email */
const MIN_WIDTH = 400

/** The stories in the order of the email, each with room for one picture: draw it, upload one, or take it out */
export function PicturesPanel({ pictures, act, onUpdate }: { pictures: StoryPictures; act: Act; onUpdate: (at: string) => void }) {
  /** The story changed last, where updating the draft is offered */
  const [changed, setChanged] = useState<number | null>(null)
  /** A new picture pushes what is under it down when it arrives */
  const [arrived, setArrived] = useState(1)
  const [large, setLarge] = useState<number | null>(null)
  /** The story whose own picture is on its way */
  const [adding, setAdding] = useState<number | null>(null)
  const { busy, doing } = act

  async function change(story: number, title: string, change: 'draw' | 'remove' | File) {
    const file = change instanceof File ? change : null
    if (file) setAdding(story)
    const done = await act.run(
      `story-${story}`,
      async () => ({ action: 'picture', story, title, change: file ? { photo: await uploadPicture(file, { minWidth: MIN_WIDTH, noTaller: true }) } : change }),
      file ? 'Picture added.' : change === 'draw' ? 'Drawn.' : 'Picture removed.',
    )
    setAdding(null)
    if (!done) return
    setChanged(story)
    // A new one is worth a proper look
    setLarge(change === 'remove' ? null : story)
  }

  const upload = (story: number, title: string, label: string) => (
    <label className={`${LINK} rounded text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${busy ? 'opacity-50' : 'cursor-pointer hover:text-ink'}`}>
      {adding === story ? 'Adding\u2026' : label}
      <input
        type="file"
        accept="image/*"
        disabled={busy}
        aria-label={`${label} for ${title}`}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) change(story, title, file)
        }}
      />
    </label>
  )

  const update = (at: string) => (
    <div className="space-y-3 rounded-lg bg-panel-alt p-3">
      <p className="text-sm text-ink">
        {act.note?.at === at && !act.note.bad && `${act.note.text} `}
        {at === 'pictures' ? "Your draft doesn't have these pictures yet." : "Your draft doesn't show this yet."} Updating it also replaces any changes made in Resend.
      </p>
      <button type="button" onClick={() => onUpdate(at)} disabled={busy} className={PRIMARY}>{busy && doing === at ? 'Updating\u2026' : 'Update the draft'}</button>
    </div>
  )

  return (
    <section aria-labelledby="pictures-title" className="p-5">
      <h4 id="pictures-title" className="text-sm font-medium text-ink">Pictures</h4>
      {!pictures.on ? (
        <p className="mt-1 text-sm text-dim">
          Pictures are off. <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Turn them on in Email settings</Link>
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-dim">One for each story, and three at most in an issue. Distill can draw one, or you can upload your own.</p>
          {pictures.stale && changed === null && <div className="mt-3">{update('pictures')}</div>}
          <div className="mt-3 empty:hidden"><Note note={act.note} at="pictures" /></div>
          <ul className="mt-2 divide-y divide-edge-dim">
            {pictures.stories.map(({ title, picture, spare }, i) => {
              const at = `story-${i}`
              const drawing = busy && doing === at && !(pictures.stale && changed === i)
              const wide = large === i && picture !== null
              return (
                <li key={i} className={`grid items-start gap-x-3 gap-y-3 py-4 ${wide ? '' : 'grid-cols-[6.5rem_minmax(0,1fr)]'}`}>
                  {picture ? (
                    <button
                      type="button"
                      onClick={() => setLarge(wide ? null : i)}
                      aria-expanded={wide}
                      aria-label={`${picture.alt || 'Picture'}. ${wide ? 'Show smaller' : 'Show larger'}`}
                      className={`block overflow-hidden rounded-lg border border-edge-dim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${wide ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- already the size the email uses */}
                      <img src={picture.src} alt="" onLoad={() => changed === i && setArrived((n) => n + 1)} className={`block w-full ${wide ? 'h-auto' : 'aspect-[9/5] bg-panel-alt object-contain'}`} />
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
                    {picture?.kind === 'product' ? (
                      <>
                        <p className="text-sm text-dim">Your product. <Link href="/dashboard/product-context#pages" className="text-accent hover:text-ink">Change it in Product Context</Link></p>
                        {upload(i, title, 'Upload another')}
                      </>
                    ) : spare ? (
                      <>
                        <p className="text-sm text-dim">It has a drawing, but the issue is full. Remove another to show it.</p>
                        {upload(i, title, 'Upload a picture')}
                      </>
                    ) : (
                      <div className="flex flex-wrap gap-x-4">
                        {picture?.kind !== 'photo' && <button type="button" disabled={busy} onClick={() => change(i, title, 'draw')} className={`${LINK} text-accent hover:text-ink`}>{drawing && adding !== i ? 'Working\u2026' : picture ? 'Try another' : 'Draw a picture'}</button>}
                        {upload(i, title, picture?.kind === 'photo' ? 'Change' : picture ? 'Upload' : 'Upload a picture')}
                        {picture && <button type="button" disabled={busy} onClick={() => change(i, title, 'remove')} className={`${LINK} text-dim hover:text-sig-high`}>Remove</button>}
                      </div>
                    )}
                    {pictures.stale && changed === i ? (
                      <>
                        <InView when={arrived}>{update(at)}</InView>
                        {act.note?.bad && <Note note={act.note} at={at} />}
                      </>
                    ) : (
                      <Note note={act.note} at={at} />
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
