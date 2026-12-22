'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CheckedSource } from '@/lib/source-suggestions'
import { formatTimeAgo } from '../../components/format-utils'

type AddState = 'adding' | 'added' | { error: string }

export function SuggestedSources() {
  const router = useRouter()
  const [searching, setSearching] = useState(false)
  const [sources, setSources] = useState<CheckedSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adds, setAdds] = useState<Record<string, AddState>>({})

  async function search() {
    setSearching(true)
    setError(null)
    try {
      const res = await fetch('/api/sources/suggest', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setSources(data.sources)
      setAdds({})
    } catch (e) {
      setError((e instanceof Error && e.message) || "Couldn't look for new sources. Try again.")
    } finally {
      setSearching(false)
    }
  }

  async function add(source: CheckedSource) {
    const mark = (s: AddState) => setAdds((prev) => ({ ...prev, [source.url]: s }))
    mark('adding')
    try {
      const res = await fetch('/api/admin/feeds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: source.name, url: source.url, category: source.category ?? undefined }),
      })
      if (!res.ok) return mark({ error: (await res.json()).error ?? "Couldn't add it" })
      mark('added')
      router.refresh()
    } catch {
      mark({ error: "Couldn't add it" })
    }
  }

  return (
    <div className="rounded-xl border border-edge bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-ink">Recommend new sources</p>
          <p className="mt-0.5 text-xs text-muted" aria-live="polite">
            {searching
              ? 'Searching, then checking that each feed works. This can take a couple of minutes.'
              : 'Finds feeds that fit your product and streams, and that you don\u2019t follow yet.'}
          </p>
        </div>
        <button
          type="button"
          onClick={search}
          disabled={searching}
          className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
        >
          {searching ? 'Searching\u2026' : sources ? 'Search again' : 'Find sources'}
        </button>
      </div>

      {error && <p className="mt-3 text-xs text-sig-high">{error}</p>}
      {sources?.length === 0 && !searching && (
        <p className="mt-3 text-xs text-muted">
          Nothing new passed the checks this time. Adding more about your product in Settings can help.
        </p>
      )}

      {sources && sources.length > 0 && (
        <ul className="mt-3 divide-y divide-edge-dim border-t border-edge-dim">
          {sources.map((s) => {
            const state = adds[s.url]
            return (
              <li key={s.url} className="flex items-start justify-between gap-3 py-3 last:pb-0">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{s.name}</span>
                    {s.category && (
                      <span className="rounded-full bg-panel-alt px-2 py-0.5 text-[10px] font-medium text-dim">
                        {s.category}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-dim">{s.reason}</p>
                  <p className="text-xs text-muted">
                    Latest, {formatTimeAgo(new Date(s.latest.date))}: {s.latest.title}
                  </p>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-xs text-muted hover:text-accent"
                  >
                    {s.url}
                  </a>
                  {typeof state === 'object' && <p className="text-xs text-sig-high">{state.error}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => add(s)}
                  disabled={state === 'adding' || state === 'added'}
                  className="shrink-0 rounded-md border border-edge px-2.5 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
                >
                  {state === 'added' ? 'Added' : state === 'adding' ? 'Adding\u2026' : 'Add'}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
