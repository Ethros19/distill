'use client'

import { useEffect, useState } from 'react'
import type { FeedTopics, TopicCount } from '@/lib/feed-topics'

/** Enough to choose from without a wall of tags */
const SHOWN_AT_FIRST = 18

type Loaded = { url: string } & ({ topics: TopicCount[]; stories: number; unlabelled: number } | { error: string })

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Take every story from a feed, or choose by the topics the feed itself puts on them */
export function TopicPicker({
  url,
  value,
  onChange,
}: {
  url: string
  value: FeedTopics | null
  onChange: (value: FeedTopics | null) => void
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [showAll, setShowAll] = useState(false)
  const choosing = value !== null

  // Waits for a pause in typing, so half an address isn't looked up
  useEffect(() => {
    if (!choosing || !url) return
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/admin/feeds/topics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
          signal: stop.signal,
        })
        const data = await res.json()
        setLoaded(res.ok ? { url, ...data } : { url, error: data.error ?? 'Couldn’t read the topics. Try again.' })
      } catch {
        if (!stop.signal.aborted) setLoaded({ url, error: 'Couldn’t read the topics. Try again.' })
      }
    }, 400)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [choosing, url])

  const current = loaded?.url === url ? loaded : null
  const found = current && 'topics' in current ? current : null
  const chosen = value?.names ?? []
  // A chosen topic stays in view even when no story in the feed has it today
  const all = [
    ...chosen.filter((name) => !found?.topics.some((t) => same(t.name, name))).map((name) => ({ name, count: 0 })),
    ...(found?.topics ?? []),
  ]
  const shown = all.filter((t, i) => showAll || i < SHOWN_AT_FIRST || chosen.some((name) => same(name, t.name)))

  function toggle(name: string) {
    if (!value) return
    const without = chosen.filter((n) => !same(n, name))
    onChange({ ...value, names: without.length < chosen.length ? without : [...chosen, name] })
  }

  return (
    <div>
      <label htmlFor="feed-stories" className="block text-xs text-dim">
        Stories to take
      </label>
      <select
        id="feed-stories"
        value={value?.mode ?? 'all'}
        onChange={(e) => onChange(e.target.value === 'all' ? null : { mode: e.target.value as FeedTopics['mode'], names: chosen })}
        className="mt-1 block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
      >
        <option value="all">All stories</option>
        <option value="only">Only the topics I choose</option>
        <option value="except">Everything except the topics I choose</option>
      </select>

      {value && (
        <div className="mt-2">
          <div aria-live="polite" className="text-xs text-muted">
            {!url ? (
              'Add the feed’s address above to see its topics.'
            ) : !current ? (
              'Reading the feed’s topics…'
            ) : 'error' in current ? (
              <span className="text-sig-high">{current.error}</span>
            ) : current.topics.length === 0 ? (
              'This feed doesn’t label its stories by topic, so there is nothing to choose from. Take all stories instead.'
            ) : (
              <>
                The number is how many of the feed’s {current.stories} latest stories have that topic.
                {current.unlabelled > 0 &&
                  ` ${current.unlabelled} ${current.unlabelled === 1 ? 'has' : 'have'} no topic and will be ${value.mode === 'only' ? 'left out' : 'kept'}.`}
              </>
            )}
          </div>
          {shown.length > 0 && (
            <div role="group" aria-label={value.mode === 'only' ? 'Topics to take' : 'Topics to leave out'} className="mt-2 flex max-h-52 flex-wrap gap-1.5 overflow-y-auto p-0.5">
              {shown.map(({ name, count }) => {
                const on = chosen.some((n) => same(n, name))
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(name)}
                    className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                      on ? 'border-ink bg-ink text-canvas' : 'border-edge text-dim hover:bg-panel-alt hover:text-ink'
                    }`}
                  >
                    {on && <span aria-hidden="true">✓ </span>}
                    {name} <span className={on ? 'opacity-70' : 'text-muted'}>{count}</span>
                  </button>
                )
              })}
            </div>
          )}
          {shown.length < all.length && (
            <button type="button" onClick={() => setShowAll(true)} className="mt-2 text-xs text-dim underline hover:text-ink">
              Show {all.length - shown.length} more
            </button>
          )}
        </div>
      )}
    </div>
  )
}
