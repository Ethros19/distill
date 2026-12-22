'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

async function step<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/sources/linear/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'The import stopped. Start it again to carry on.')
  return data as T
}

const items = (n: number) => `${n.toLocaleString()} item${n === 1 ? '' : 's'}`

/** Bring in Linear activity from before the webhook, or from while it was off. */
export function LinearImport({ waiting }: { waiting: number }) {
  const [since, setSince] = useState('')
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function structure() {
    for (;;) {
      const r = await step<{ done: number; failed: number; waiting: number }>({ step: 'structure' })
      if (r.waiting === 0) return
      if (r.done === 0) {
        throw new Error(`${items(r.waiting)} could not be processed. Check your AI key and credit, then click "Process waiting items".`)
      }
      setMessage(`Processing with AI: ${items(r.waiting)} left. Keep this page open.`)
    }
  }

  async function run(fetchFirst: boolean) {
    setRunning(true)
    setError(null)
    setMessage(fetchFirst ? 'Fetching from Linear…' : 'Processing with AI…')
    try {
      let imported = 0
      if (fetchFirst) {
        let next: { kind?: string; cursor?: string | null } | null = {}
        while (next) {
          const page: { imported: number; next: { kind: string; cursor: string | null } | null } = await step({ step: 'fetch', since, ...next })
          imported += page.imported
          next = page.next
          setMessage(`Fetching from Linear: ${items(imported)} so far. Keep this page open.`)
        }
      }
      await structure()
      setMessage(fetchFirst ? `Done. ${items(imported)} imported.` : 'Done.')
    } catch (e) {
      setMessage(null)
      setError(e instanceof Error ? e.message : 'The import stopped. Start it again to carry on.')
    } finally {
      setRunning(false)
      router.refresh()
    }
  }

  const button =
    'rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50'

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-muted">
          Import history since
          <input
            type="date"
            value={since}
            onChange={(e) => setSince(e.target.value)}
            disabled={running}
            className="rounded-lg border border-edge bg-panel px-2 py-1 text-xs text-ink"
          />
        </label>
        <button type="button" onClick={() => run(true)} disabled={running || !since} className={button}>
          {running ? 'Working…' : 'Import'}
        </button>
        {waiting > 0 && !running && (
          <button type="button" onClick={() => run(false)} className={button}>
            Process waiting items ({waiting.toLocaleString()})
          </button>
        )}
      </div>
      {message && <p role="status" className="text-xs text-muted">{message}</p>}
      {error && <p role="alert" className="text-xs text-sig-high">{error}</p>}
    </div>
  )
}
