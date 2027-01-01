import { useState } from 'react'
import type { StoryPicture } from '@/lib/story-pictures'

/** The picture under the opening, with its buttons on it. Shown on an article's own page, so its looks are in lib/news-html.ts. change: leave out where a picture can only be removed. */
export function CanvasPicture({ picture, off, why, draw, change, remove }: { picture: Pick<StoryPicture, 'src' | 'alt'> | undefined; off: boolean; /** What to do first, when the buttons wait for something */ why?: string; draw?: () => void; change?: (file: File) => Promise<unknown>; remove: () => void }) {
  const [adding, setAdding] = useState(false)
  const wait = off || adding || why !== undefined
  if (!picture && !change) return null
  return (
    <div className={`pic ${picture ? '' : 'none'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already the size the page uses */}
      {picture && <img src={picture.src} alt={picture.alt} />}
      <div className="tools">
        {change && (
          <label className={`tool ${wait ? 'off' : ''}`}>
            {adding ? 'Adding\u2026' : picture ? 'Use another picture' : 'Add a picture'}
            <input
              type="file"
              accept="image/*"
              disabled={wait}
              onChange={async (e) => {
                const input = e.target
                const file = input.files?.[0]
                if (!file) return
                setAdding(true)
                await change(file)
                input.value = ''
                setAdding(false)
              }}
            />
          </label>
        )}
        {draw && <button type="button" className="tool" disabled={wait} onClick={draw}>{picture ? 'Draw another' : 'Draw one'}</button>}
        {picture && <button type="button" className="tool" disabled={wait} onClick={remove}>Take it off</button>}
        {why && <span>{why}</span>}
      </div>
    </div>
  )
}
