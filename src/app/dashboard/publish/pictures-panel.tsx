import Link from 'next/link'
import { useState } from 'react'
import type { StoryPictures } from '@/lib/newsletter'

const LINK = 'text-sm disabled:opacity-50'

/** One picture for each story at most: draw another, or take it out */
export function PicturesPanel({
  pictures,
  busy,
  run,
  onUpdate,
  asking,
}: {
  pictures: StoryPictures
  busy: boolean
  run: (body: object, done: string) => Promise<boolean>
  /** Asks before replacing the draft */
  onUpdate: () => void
  /** That question is showing already */
  asking: boolean
}) {
  const [drawing, setDrawing] = useState<number | null>(null)

  async function change(story: number, title: string, change: 'draw' | 'remove') {
    setDrawing(change === 'draw' ? story : null)
    await run({ action: 'drawing', story, title, change }, change === 'draw' ? 'Drawn.' : 'Picture removed.')
    setDrawing(null)
  }

  return (
    <section aria-labelledby="pictures-title" className="space-y-3 rounded-xl border border-edge bg-panel p-5">
      <h4 id="pictures-title" className="text-sm font-medium text-ink">Pictures</h4>
      {!pictures.on ? (
        <p className="text-sm text-dim">
          Pictures are off. <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Turn them on in Email settings</Link>
        </p>
      ) : (
        <>
          {pictures.stale && !asking && (
            <div className="space-y-2 rounded-lg bg-panel-alt p-3">
              <p className="text-sm text-ink">Your draft doesn&apos;t have these pictures yet.</p>
              <button type="button" onClick={onUpdate} disabled={busy} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">Update the draft</button>
            </div>
          )}
          <ul className="divide-y divide-edge-dim">
            {pictures.stories.map(({ title, picture, spare }, i) => (
              <li key={i} className="space-y-2 py-3">
                <p className="text-sm text-ink">{title}</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn on request, at the size the email uses */}
                {picture && <img src={picture.src} alt={picture.alt} className="block h-auto w-full rounded-lg border border-edge-dim" />}
                {picture?.kind === 'product' ? (
                  <p className="text-sm text-dim">Your product. <Link href="/dashboard/product-context#pages" className="text-accent hover:text-ink">Change it in Product Context</Link></p>
                ) : spare ? (
                  <p className="text-sm text-dim">Has a drawing, but three pictures is the most a newsletter shows. Remove another to show it.</p>
                ) : (
                  <div className="flex gap-4">
                    <button type="button" disabled={busy} onClick={() => change(i, title, 'draw')} className={`${LINK} text-accent hover:text-ink`}>{drawing === i ? 'Drawing\u2026' : picture ? 'Try another' : 'Draw a picture'}</button>
                    {picture && <button type="button" disabled={busy} onClick={() => change(i, title, 'remove')} className={`${LINK} text-dim hover:text-sig-high`}>Remove</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
