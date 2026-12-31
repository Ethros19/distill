'use client'

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { step, type Group, type Place } from '@/lib/paper/issue'
import { SECONDARY, type Act } from '../act'
import { Note } from '../note'
import type { PlaceName, ReportArticle } from './proof'

/** Where something dragged would land */
interface Spot {
  place: Place
  before: string | null
}

const same = (a: Spot | null, b: Spot) => a?.place === b.place && a.before === b.before

/** The stories in the order they are printed. Drag one, and the page lays itself out around it. */
export function RunningOrder({ stories, sections, version, act, open, add }: { stories: ReportArticle[]; sections: PlaceName[]; version: string; act: Act; open: (id: string) => void; add: () => void }) {
  const { busy } = act
  const [dragging, setDragging] = useState<string | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const names = new Map(stories.map((s) => [s.id, s.headline]))
  const idsAt = (place: Place) => stories.filter((s) => s.place === place).map((s) => s.id)
  const front: (Group & { label: string })[] = [
    { place: 'lead', label: 'Leads the front page', ids: idsAt('lead') },
    { place: 'front', label: 'Also on the front page', ids: idsAt('front') },
  ]
  const groups = [
    ...front.filter((g) => g.ids.length > 0),
    // With two or fewer, all of them are on the front
    ...(stories.length > 2 ? sections.map(({ value, label }) => ({ place: value, label, ids: idsAt(value) })) : []),
  ]

  /** The page is made again after a move, so the keyboard has to be put back where it was */
  const handles = useRef(new Map<string, HTMLButtonElement>())
  const moved = useRef<string | null>(null)
  useEffect(() => {
    if (moved.current) handles.current.get(moved.current)?.focus()
    moved.current = null
  }, [version])

  async function move(id: string, to: Spot, byKey = false) {
    const from = groups.find((g) => g.ids.includes(id))
    const after = from?.ids[from.ids.indexOf(id) + 1] ?? null
    if (busy || to.before === id || (from?.place === to.place && (to.before === after || to.place === 'lead' || to.place === 'front'))) return
    if (byKey) moved.current = id
    const label = groups.find((g) => g.place === to.place)?.label
    const says = to.place === 'lead' ? 'This one leads now.' : to.place === 'front' ? 'On the front page now.' : `Moved, under ${label}.`
    if (!(await act.run('order', { action: 'move', version, id, ...to }, says))) moved.current = null
  }

  function press(e: KeyboardEvent, id: string) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const to = step(groups, id, e.key === 'ArrowDown')
    if (to) void move(id, to, true)
  }

  function over(e: DragEvent<HTMLElement>, to: Spot) {
    if (!dragging) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (!same(spot, to)) setSpot(to)
  }

  const end = () => {
    setDragging(null)
    setSpot(null)
  }

  const line = (edge: string) => <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 ${edge} h-0.5 rounded bg-accent`} />

  return (
    <section aria-labelledby="order-title" className="rounded-xl border border-edge bg-panel p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h4 id="order-title" className="text-sm font-medium text-ink">Running order</h4>
          <p className="mt-0.5 text-xs text-dim">Drag a story by its handle. The page lays itself out again.</p>
        </div>
        <button type="button" onClick={add} disabled={busy} className={`${SECONDARY} shrink-0 px-3 py-1.5`}>Add an article</button>
      </div>
      <div
        className="mt-3 space-y-3"
        onDrop={(e) => {
          if (!dragging || !spot) return
          e.preventDefault()
          void move(dragging, spot)
          end()
        }}
      >
        {groups.map(({ place, label, ids }) => {
          const onFront = place === 'lead' || place === 'front'
          const taking = onFront && spot?.place === place
          return (
            <div key={place} className={taking ? 'rounded-lg outline-2 outline-offset-2 outline-accent' : ''}>
              <h5 onDragOver={(e) => over(e, { place, before: onFront ? null : (ids[0] ?? null) })} className="relative pb-0.5 text-xs text-dim">
                {label}
                {!onFront && ids.length === 0 && spot?.place === place && line('bottom-0')}
              </h5>
              <ul>
                {ids.map((id, i) => {
                  const title = names.get(id)!
                  return (
                    <li
                      key={id}
                      onDragOver={(e) => {
                        const { top, height } = e.currentTarget.getBoundingClientRect()
                        over(e, { place, before: onFront ? null : e.clientY < top + height / 2 ? id : (ids[i + 1] ?? null) })
                      }}
                      className={`relative flex items-center gap-1 ${dragging === id ? 'opacity-40' : ''}`}
                    >
                      {!onFront && same(spot, { place, before: id }) && line('-top-px')}
                      {!onFront && i === ids.length - 1 && same(spot, { place, before: null }) && line('-bottom-px')}
                      <button
                        ref={(element) => {
                          if (element) handles.current.set(id, element)
                          else handles.current.delete(id)
                        }}
                        type="button"
                        draggable={!busy}
                        // Not disabled, which would lose the keyboard's place between moves
                        aria-disabled={busy}
                        aria-label={`Move “${title}”. ${label}. Press the up or down arrow key.`}
                        title="Drag to move"
                        onKeyDown={(e) => press(e, id)}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move'
                          // Firefox only drags something that carries data
                          e.dataTransfer.setData('text/plain', title)
                          const row = e.currentTarget.closest('li')
                          if (row) e.dataTransfer.setDragImage(row, 12, 16)
                          setDragging(id)
                        }}
                        onDragEnd={end}
                        className={`-ml-2 shrink-0 rounded-md px-2 py-1.5 text-muted hover:bg-panel-alt hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${busy ? 'cursor-default opacity-50' : 'cursor-grab active:cursor-grabbing'}`}
                      >
                        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
                          {[2.5, 7.5, 12.5].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" />))}
                        </svg>
                      </button>
                      <button type="button" onClick={() => open(id)} disabled={busy} title={title} className={`min-w-0 flex-1 truncate rounded-md px-1 py-1.5 text-left text-sm hover:text-accent focus-visible:outline-2 focus-visible:outline-accent ${place === 'lead' ? 'font-medium text-ink' : 'text-ink'}`}>
                        {title}
                      </button>
                      <button type="button" disabled={busy} onClick={() => act.run('out', { action: 'out', version, id, out: true }, 'Left out. The page is laid out again.')} aria-label={`Leave out “${title}”`} title="Leave it out" className="-mr-2 shrink-0 rounded-md p-1.5 text-muted hover:bg-panel-alt hover:text-sig-high focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                          <path d="M3 3l8 8M11 3l-8 8" />
                        </svg>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
        {stories.length === 0 && <p className="text-sm text-dim">There are no stories in this paper.</p>}
      </div>
      <div className="mt-3 empty:hidden"><Note note={act.note} at="order" /></div>
      <div className="mt-3 empty:hidden"><Note note={act.note} at="add" /></div>
    </section>
  )
}
