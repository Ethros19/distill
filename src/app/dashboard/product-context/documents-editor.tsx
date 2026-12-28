'use client'

import { useState } from 'react'
import { DOCUMENTS_MAX, type TeamDocument } from '@/lib/documents'

const FIELD = 'w-full min-w-0 rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none'

/** Documents that already exist, so a signal links to one in place of asking for it again */
export function DocumentsEditor({ initial }: { initial: TeamDocument[] }) {
  const [saved, setSaved] = useState(initial)
  const [documents, setDocuments] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const dirty = JSON.stringify(documents) !== JSON.stringify(saved)
  const complete = documents.every((d) => d.title.trim() && d.url.trim() && d.about.trim())

  function change(next: TeamDocument[]) {
    setDocuments(next)
    setMessage(null)
  }
  const edit = (id: string, part: Partial<TeamDocument>) => change(documents.map((d) => (d.id === id ? { ...d, ...part } : d)))

  async function save() {
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch('/api/settings/documents', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documents: documents.map((d) => ({ ...d, url: d.url.trim() })) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "The documents weren't saved. Try again.")
      setSaved(data.documents)
      setDocuments(data.documents)
      setMessage({ text: 'Saved. The next synthesis will check them.', failed: false })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : "The documents weren't saved. Try again.", failed: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {documents.length === 0 && <p className="text-sm text-dim">No documents yet.</p>}
      {documents.length > 0 && (
        <ul className="space-y-5">
          {documents.map((d) => (
            <li key={d.id} className="space-y-2">
              <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                <input aria-label="Title" value={d.title} maxLength={200} disabled={busy} placeholder="Title" onChange={(e) => edit(d.id, { title: e.target.value })} className={FIELD} />
                <input aria-label={`Link to ${d.title || 'this document'}`} value={d.url} maxLength={2000} disabled={busy} inputMode="url" placeholder="https://" onChange={(e) => edit(d.id, { url: e.target.value })} className={FIELD} />
                <div className="flex gap-3 text-sm">
                  {/^https?:\/\//.test(d.url) && <a href={d.url} target="_blank" rel="noreferrer" aria-label={`Open ${d.title}`} className="text-accent hover:text-ink">Open</a>}
                  <button type="button" disabled={busy} aria-label={`Remove ${d.title || 'this document'}`} onClick={() => change(documents.filter((other) => other.id !== d.id))} className="text-dim hover:text-sig-high disabled:opacity-50">Remove</button>
                </div>
              </div>
              <textarea aria-label={`What ${d.title || 'this document'} covers`} rows={2} value={d.about} maxLength={600} disabled={busy} placeholder="What it covers, who it is for, and whether it is finished" onChange={(e) => edit(d.id, { about: e.target.value })} className={FIELD} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {documents.length < DOCUMENTS_MAX && (
          <button type="button" disabled={busy} onClick={() => change([...documents, { id: crypto.randomUUID(), title: '', url: '', about: '' }])} className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:text-ink disabled:opacity-50">Add a document</button>
        )}
        {dirty && (
          <button type="button" disabled={busy || !complete} onClick={save} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{busy ? 'Saving\u2026' : 'Save documents'}</button>
        )}
      </div>
      {message && <p role={message.failed ? 'alert' : 'status'} className={`text-sm ${message.failed ? 'text-sig-high' : 'text-sig-low'}`}>{message.text}</p>}
    </div>
  )
}
