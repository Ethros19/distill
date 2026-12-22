'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export interface SettingField {
  key: string
  label: string
  placeholder?: string
  hint?: string
  kind: 'secret' | 'text' | 'toggle'
}

/** Edit saved connection settings. Secrets are write-only: only a mask ever comes back. */
export function ConnectionSettingsForm({ fields, toggles = {} }: { fields: SettingField[]; toggles?: Record<string, boolean> }) {
  const router = useRouter()
  const [saved, setSaved] = useState<Record<string, string>>({})
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [problems, setProblems] = useState<{ title: string }[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/settings/api-keys')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setSaved)
      .catch(() => setError("Couldn't load the saved settings. Reload the page."))
  }, [])

  function edit(key: string, value: string) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setStatus('idle')
  }

  async function save(changes: Record<string, string>) {
    setStatus('saving')
    setError('')
    try {
      const res = await fetch('/api/settings/api-keys', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result.error)
      setProblems(result.problems ?? [])
      setSaved(await (await fetch('/api/settings/api-keys')).json())
      setDraft({})
      setStatus('saved')
      router.refresh()
    } catch (e) {
      setStatus('idle')
      setError((e instanceof Error && e.message) || "Couldn't save. Try again.")
    }
  }

  return (
    <form
      className="mt-3 space-y-3 border-t border-edge-dim pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        save(draft)
      }}
    >
      {fields.map((f) =>
        f.kind === 'toggle' ? (
          <label key={f.key} className="flex items-center gap-2 text-xs text-dim">
            <input
              type="checkbox"
              checked={(draft[f.key] ?? saved[f.key] ?? String(toggles[f.key] ?? false)) === 'true'}
              onChange={(e) => edit(f.key, String(e.target.checked))}
              className="rounded border-edge"
            />
            {f.label}
          </label>
        ) : (
          <div key={f.key}>
            <div className="mb-1 flex items-center gap-2">
              <label htmlFor={`setting-${f.key}`} className="text-xs font-medium text-dim">
                {f.label}
              </label>
              {f.kind === 'secret' && saved[f.key] && (
                <>
                  <span className="text-[11px] text-sig-low">saved {saved[f.key]}</span>
                  <button
                    type="button"
                    onClick={() => save({ [f.key]: '' })}
                    className="text-[11px] text-muted underline hover:text-sig-high"
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
            <input
              id={`setting-${f.key}`}
              type={f.kind === 'secret' ? 'password' : 'text'}
              autoComplete="off"
              value={draft[f.key] ?? (f.kind === 'text' ? saved[f.key] ?? '' : '')}
              onChange={(e) => edit(f.key, e.target.value)}
              placeholder={f.kind === 'secret' && saved[f.key] ? 'Paste a new one to replace it' : f.placeholder}
              className="w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {f.hint && <p className="mt-1 text-[11px] text-muted">{f.hint}</p>}
          </div>
        ),
      )}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={status === 'saving' || Object.keys(draft).length === 0}
          className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent/90 disabled:opacity-50"
        >
          {status === 'saving' ? 'Saving and checking\u2026' : 'Save'}
        </button>
        {status === 'saved' && problems.length === 0 && <span className="text-xs text-sig-low">Saved and working</span>}
        {status === 'saved' && problems.length > 0 && (
          <span role="alert" className="text-xs text-sig-high">
            Saved, but: {problems.map((p) => p.title).join('. ')}.
          </span>
        )}
        {error && (
          <span role="alert" className="text-xs text-sig-high">
            {error}
          </span>
        )}
      </div>
    </form>
  )
}
