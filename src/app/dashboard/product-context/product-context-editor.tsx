'use client'

import { useState } from 'react'
import type { WebsiteScanState } from '@/lib/website-scan'

const URL_BASE = '/api/settings/product-context'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.')
  return data
}

export function ProductContextEditor({
  initialValue,
  initialUpdatedAt,
  initialWebsite,
  initialScan,
}: {
  initialValue: string
  initialUpdatedAt: string | null
  initialWebsite: string
  initialScan: WebsiteScanState | null
}) {
  const [saved, setSaved] = useState({ value: initialValue, at: initialUpdatedAt })
  const [value, setValue] = useState(initialValue)
  const [website, setWebsite] = useState(initialWebsite)
  const [scan, setScan] = useState(initialScan)
  const [busy, setBusy] = useState<'scan' | 'save' | null>(null)
  const [error, setError] = useState(initialScan?.error ?? '')
  const [note, setNote] = useState('')
  const dirty = value !== saved.value
  const proposal = scan?.proposal

  async function run(kind: 'scan' | 'save', work: () => Promise<void>) {
    setBusy(kind)
    setError('')
    setNote('')
    try {
      await work()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const save = (text: string) =>
    run('save', async () => {
      await send(URL_BASE, 'PUT', { productContext: text })
      setSaved({ value: text, at: new Date().toISOString() })
      setValue(text)
      setNote('Saved. The next synthesis will use it.')
    })

  const rescan = () =>
    run('scan', async () => {
      const { state } = await send(`${URL_BASE}/scan`, 'POST', { website })
      setScan(state)
      if (!state.proposal) setNote(`Read ${state.pages} pages. Your description is up to date.`)
    })

  const accept = (text: string) =>
    run('save', async () => {
      await send(URL_BASE, 'PUT', { productContext: text })
      setSaved({ value: text, at: new Date().toISOString() })
      setValue(text)
      setScan((s) => s && { ...s, proposal: undefined })
      setNote('Updated. The next synthesis will use it.')
      await send(`${URL_BASE}/scan`, 'DELETE')
    })

  const decline = () =>
    run('save', async () => {
      await send(`${URL_BASE}/scan`, 'DELETE')
      setScan((s) => s && { ...s, proposal: undefined })
    })

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          rescan()
        }}
      >
        <label className="min-w-0 flex-1 basis-64">
          <span className="mb-1.5 block text-xs font-medium text-dim">Company website</span>
          <input
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://example.com"
            inputMode="url"
            className="w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={busy !== null || !website.trim()}
          className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy === 'scan' ? 'Reading your website\u2026' : 'Update from website'}
        </button>
      </form>
      <p className="text-xs text-muted" suppressHydrationWarning>
        {saved.at && `Description last updated ${day(saved.at)}. `}
        {scan?.checkedAt && `Website last checked ${day(scan.checkedAt)}. `}
        Checked every Sunday. You approve any change before it is used.
      </p>

      {error && <p role="alert" className="text-sm text-sig-high">{error}</p>}
      {note && <p role="status" className="text-sm text-sig-low">{note}</p>}

      {proposal && (
        <section className="rounded-lg border border-accent/40 bg-accent-wash p-4" aria-label="Proposed update">
          <h4 className="text-sm font-semibold text-ink">
            {saved.value ? 'Your website has something new' : 'Description written from your website'}
          </h4>
          {proposal.changes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
              {proposal.changes.map((change) => <li key={change}>{change}</li>)}
            </ul>
          )}
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-medium text-accent">Read the full new description</summary>
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-canvas p-3 font-mono text-xs text-ink">{proposal.text}</pre>
          </details>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={() => accept(proposal.text)}
              disabled={busy !== null}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              Use new description
            </button>
            <button
              onClick={decline}
              disabled={busy !== null}
              className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:text-ink disabled:opacity-50"
            >
              Keep current
            </button>
          </div>
        </section>
      )}

      <textarea
        aria-label="Product description"
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          setNote('')
        }}
        rows={16}
        className="w-full rounded-lg border border-edge-dim bg-canvas px-4 py-3 font-mono text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
        placeholder={`Who we are: what we make, who buys it, and who we compete with.\n\n## Reports\n- Export to PDF ✓\n- Scheduled email delivery ✗\n\n## Dashboard\n- Saved filters ✓\n- Team sharing ✗`}
      />
      <button
        onClick={() => save(value)}
        disabled={busy !== null || !dirty}
        className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
          dirty ? 'bg-accent text-white hover:opacity-90' : 'cursor-not-allowed bg-panel-alt text-muted'
        }`}
      >
        {busy === 'save' ? 'Saving\u2026' : 'Save'}
      </button>
    </div>
  )
}
