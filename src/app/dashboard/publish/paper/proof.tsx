'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Place } from '@/lib/paper/issue'

/** A place in the paper, as a person knows it */
export interface PlaceName {
  value: Place
  label: string
}

interface Known {
  id: string
  headline: string
  url: string
  publication: string
  /** Left out of the paper by a person */
  out: boolean
}
export interface ReportArticle extends Known {
  kind: 'report'
  standfirst: string
  text: string
  forUs: string
  plain: boolean
  hasPicture: boolean
  /** A person wrote it here, so it has no source */
  own: boolean
  place: Place
}
/** note: from a call or an email of the team's own */
export type Article = ReportArticle | (Known & { kind: 'brief' }) | (Known & { kind: 'note'; text: string })

/** The last paper that was made */
export interface Proof {
  version: string
  date: string
  madeAt: string
  sentAt: string | null
  /** It is being handed over right now */
  sending: boolean
  /** When it reaches its readers */
  arrives: string
  /** Who gets it when it is sent now. Once it is sent, those who still haven't got it. */
  to: string[]
  /** The paper for its day or a later one went out, this one or another */
  gone: boolean
  /** Its reviewer was asked to send it */
  waits: boolean
  by: string | null
  subject: string
  html: string
  /** Whether the strip with the product's figures is in it */
  hasFigures: boolean
  articles: Article[]
  /** The sections inside, in the order they are printed */
  sections: PlaceName[]
  /** Where an article can go */
  places: PlaceName[]
  /** Headlines that don't fit in an email */
  noRoom: string[]
}

interface Box {
  id: string
  top: number
  left: number
  width: number
  height: number
}

/** Where each article is on the page. One that runs over several rows gets one box around all of them. */
function boxesIn(page: Document): Box[] {
  const found = new Map<string, DOMRect>()
  for (const part of page.querySelectorAll<HTMLElement>('[data-article]')) {
    const id = part.dataset.article!
    const { left, top, right, bottom } = part.getBoundingClientRect()
    const had = found.get(id)
    const [x, y] = [Math.min(left, had?.left ?? left), Math.min(top, had?.top ?? top)]
    found.set(id, new DOMRect(x, y, Math.max(right, had?.right ?? right) - x, Math.max(bottom, had?.bottom ?? bottom) - y))
  }
  return [...found].map(([id, { top, left, width, height }]) => ({ id, top, left, width, height }))
}

/**
 * The paper as it will arrive. Nothing in it can run, so its articles can't
 * take a click themselves: each has a clear button laid over it instead.
 */
export function ProofPage({ proof, picked, pick }: { proof: Proof; picked: string | null; pick: ((id: string) => void) | null }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])

  const measure = useCallback(() => {
    const page = frame.current?.contentDocument
    if (!page?.body) return
    setHeight(page.body.scrollHeight)
    setBoxes(boxesIn(page))
  }, [])
  useEffect(() => {
    const element = frame.current
    if (!element) return
    // The page may be there before this is listening
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [measure, proof.version])

  const names = new Map(proof.articles.map((a) => [a.id, a.headline]))
  return (
    <div tabIndex={-1} className="h-[75vh] overflow-y-auto bg-[#e9e4d6] lg:h-[calc(100vh-19rem)] lg:min-h-96">
      <div className="relative">
        {/* allow-same-origin is only for measuring it. Without allow-scripts, nothing inside can use it.
            A changed paper gets a new frame in the same place, so the page stays where it was scrolled to. */}
        <iframe key={proof.version} ref={frame} title={proof.subject} sandbox="allow-same-origin" srcDoc={proof.html} onLoad={measure} scrolling="no" style={{ height: height || '75vh' }} className="block w-full" />
        {pick &&
          boxes.map(({ id, ...at }) => (
            <button
              key={id}
              type="button"
              onClick={() => pick(id)}
              aria-pressed={picked === id}
              aria-label={`Change “${names.get(id) ?? 'this article'}”`}
              style={{ top: at.top - 6, left: at.left - 6, width: at.width + 12, height: at.height + 12 }}
              className={`group absolute rounded-md outline-offset-0 focus-visible:outline-3 focus-visible:outline-accent ${picked === id ? 'bg-accent/10 outline-3 outline-accent' : 'hover:bg-accent/10 hover:outline-2 hover:outline-accent'}`}
            >
              <span aria-hidden="true" className={`absolute right-2 top-2 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white ${picked === id ? '' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`}>{picked === id ? 'Changing' : 'Change'}</span>
            </button>
          ))}
      </div>
    </div>
  )
}
