'use client'

import type { TiptapEditorHTMLElement } from '@tiptap/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
  /** Markdown */
  text: string
  forUs: string
  /** Its picture is kept, but not printed */
  plain: boolean
  /** As it is printed, to show in the page */
  picture: string | null
  credit: string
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
  /** Whether it has anything from Linear in it */
  hasWork: boolean
  articles: Article[]
  /** The sections inside, in the order they are printed */
  sections: PlaceName[]
  /** Where an article can go */
  places: PlaceName[]
  /** Headlines that don't fit in an email */
  noRoom: string[]
}

/** How an article is laid out: across the front page, next to its picture, or under it */
export type Shape = 'lead' | 'beside' | 'stacked'

/** Where the article that is being changed goes on the page */
export interface Spot {
  /** Null when it isn't on the page yet */
  shape: Shape | null
  /** As narrow as on a phone, where the paper has one column */
  phone: boolean
}

interface Box {
  id: string
  top: number
  left: number
  width: number
  height: number
}

/** The paper has one column up to here, as lib/paper/render.ts says */
const PHONE = 620

/** The paper makes room for the article that is being changed: its own place, as high as the editor that lies over it */
const ROOM = `[data-gone],tr[data-room]>td>*{display:none!important}[data-room]{visibility:hidden!important;overflow:hidden!important}:is(div,p,table)[data-room]{display:block!important;box-sizing:border-box;height:var(--room)!important}tr[data-room]>td{height:var(--room)!important;padding:0!important}`

const partsOf = (page: Document, id: string) => [...page.querySelectorAll<HTMLElement>('[data-article]')].filter((part) => part.dataset.article === id)

/** Empties the place of one article. One that isn't on the page goes at the top. Answers with that place. */
function makeRoom(page: Document, id: string | null): HTMLElement | null {
  for (const part of page.querySelectorAll('[data-room],[data-gone]')) {
    part.removeAttribute('data-room')
    part.removeAttribute('data-gone')
  }
  if (id === null) return null
  if (!page.getElementById('room')) {
    const style = page.createElement('style')
    style.id = 'room'
    style.textContent = ROOM
    page.head.append(style)
  }
  const [first = page.querySelector<HTMLElement>('[data-front]'), ...rest] = partsOf(page, id)
  first?.setAttribute('data-room', '')
  for (const part of rest) part.setAttribute('data-gone', '')
  return first
}

/** Where each article is on the page. One that runs over several rows gets one box around all of them. */
function boxesIn(page: Document): Box[] {
  const found = new Map<string, DOMRect>()
  for (const part of page.querySelectorAll<HTMLElement>('[data-article]:not([data-gone])')) {
    const id = part.dataset.article!
    const { left, top, right, bottom } = part.getBoundingClientRect()
    const had = found.get(id)
    const [x, y] = [Math.min(left, had?.left ?? left), Math.min(top, had?.top ?? top)]
    found.set(id, new DOMRect(x, y, Math.max(right, had?.right ?? right) - x, Math.max(bottom, had?.bottom ?? bottom) - y))
  }
  return [...found].map(([id, { top, left, width, height }]) => ({ id, top, left, width, height }))
}

const shapeOf = (part: HTMLElement): Shape | null => (part.hasAttribute('data-front') ? null : part.tagName === 'TR' ? 'lead' : part.tagName === 'TABLE' ? 'beside' : 'stacked')

/** Puts the cursor where the person clicked, if that is in some text */
function putCursor(editor: HTMLElement, { x, y }: { x: number; y: number }): boolean {
  const range = document.createRange()
  const at = document.caretPositionFromPoint?.(x, y)
  const old = at ? null : document.caretRangeFromPoint?.(x, y)
  const [node, offset] = at ? [at.offsetNode, at.offset] : old ? [old.startContainer, old.startOffset] : [null, 0]
  const words = node?.parentElement?.closest<HTMLElement>('[contenteditable="true"]')
  if (!node || !words || !editor.contains(words)) return false
  // The story's editor keeps its own cursor, and would put it back
  const story = (words as Partial<TiptapEditorHTMLElement>).editor
  if (story) {
    story.commands.focus(story.view.posAtCoords({ left: x, top: y })?.pos ?? 'start', { scrollIntoView: false })
    return true
  }
  words.focus({ preventScroll: true })
  range.setStart(node, offset)
  getSelection()?.removeAllRanges()
  getSelection()?.addRange(range)
  return true
}

/**
 * The paper as it will arrive. Nothing in it can run, so its articles can't
 * take a click or be typed in themselves: each has a clear button laid over
 * it, and the one that is picked has an editor that looks the same.
 */
export function ProofPage({ proof, picked, pick, unsaved, children }: { proof: Proof; picked: string | null; pick: ((id: string) => void) | null; unsaved: string[]; children: (spot: Spot) => ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [spot, setSpot] = useState<(Spot & { id: string; top: number; left: number; width: number }) | null>(null)
  /** From the top left of the article, because the page gets another width when the editor opens */
  const clicked = useRef<{ x: number; y: number } | null>(null)

  const measure = useCallback(() => {
    const page = frame.current?.contentDocument
    if (!page?.body) return
    const before = picked === null ? [] : partsOf(page, picked)
    const shape = before[0] ? shapeOf(before[0]) : null
    page.documentElement.style.setProperty('--room', `${editor.current?.offsetHeight ?? 300}px`)
    const room = makeRoom(page, picked)
    setHeight(page.body.scrollHeight)
    setBoxes(boxesIn(page))
    const phone = page.documentElement.clientWidth <= PHONE
    const at = room?.getBoundingClientRect()
    setSpot(picked !== null && at ? { id: picked, shape, phone, top: at.top, left: at.left, width: at.width } : null)
  }, [picked])
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    // The page may be there before this is listening
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [measure, proof.version])

  // The editor grows with what is typed, and the paper with it
  const editing = spot !== null && spot.id === picked ? spot : null
  const open = editing?.id ?? null
  const was = useRef(open)
  useLayoutEffect(() => {
    const element = editor.current
    if (!element || open === null) return
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [open, measure])
  useEffect(() => {
    // The keyboard goes on from the page, not from the top of the screen
    if (was.current !== null && open === null) scroller.current?.focus({ preventScroll: true })
    was.current = open
  }, [open])
  useEffect(() => {
    const [element, outer] = [editor.current, scroller.current]
    if (!element || !outer || open === null) return
    // The story's editor only takes a cursor once it is in the page
    const frame = requestAnimationFrame(() => {
      const point = clicked.current
      clicked.current = null
      const corner = element.getBoundingClientRect()
      if (point && putCursor(element, { x: corner.left + point.x, y: corner.top + point.y })) return
      const top = element.offsetTop
      if (top < outer.scrollTop || top > outer.scrollTop + outer.clientHeight - 200) outer.scrollTop = top - 16
      element.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  const names = new Map(proof.articles.map((a) => [a.id, a.headline]))
  return (
    <div ref={scroller} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto bg-[#e9e4d6] outline-none">
      <div className="relative">
        {/* allow-same-origin is only for measuring it and making room. Without allow-scripts, nothing inside can use it.
            A changed paper gets a new frame in the same place, so the page stays where it was scrolled to. */}
        <iframe key={proof.version} ref={frame} title={proof.subject} sandbox="allow-same-origin" srcDoc={proof.html} onLoad={measure} scrolling="no" style={{ height: height || '75vh' }} className="block w-full" />
        {pick &&
          boxes.filter(({ id }) => id !== picked).map(({ id, ...at }) => (
            <button
              key={id}
              type="button"
              onClick={(e) => {
                // A key press has no place
                const corner = frame.current?.getBoundingClientRect()
                clicked.current = e.detail > 0 && corner ? { x: e.clientX - corner.left - at.left, y: e.clientY - corner.top - at.top } : null
                pick(id)
              }}
              aria-label={`Change “${names.get(id) ?? 'this article'}”${unsaved.includes(id) ? ', not saved yet' : ''}`}
              style={{ top: at.top - 6, left: at.left - 6, width: at.width + 12, height: at.height + 12 }}
              className={`group absolute cursor-text rounded-md outline-offset-0 hover:bg-accent/10 hover:outline-2 hover:outline-accent focus-visible:outline-3 focus-visible:outline-accent ${unsaved.includes(id) ? 'outline-2 outline-dashed outline-accent' : ''}`}
            >
              <span aria-hidden="true" className={`absolute right-2 top-2 rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white ${unsaved.includes(id) ? '' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`}>{unsaved.includes(id) ? 'Not saved yet' : 'Change'}</span>
            </button>
          ))}
        {editing && (
          <div key={editing.id} ref={editor} className="absolute outline-3 outline-offset-6 outline-accent" style={{ top: editing.top, left: editing.left, width: editing.width }}>
            {children(editing)}
          </div>
        )}
      </div>
    </div>
  )
}
