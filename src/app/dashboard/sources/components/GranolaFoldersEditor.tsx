'use client'

import { useEffect, useMemo, useState } from 'react'

interface Folder {
  id: string
  name: string
  parentFolderId: string | null
}

interface FoldersResponse {
  configured: boolean
  keySource: 'settings' | 'env' | null
  keyHint: string | null
  canStoreKey: boolean
  folders: Folder[]
  selected: string[]
  error?: string
}

const EMPTY: FoldersResponse = {
  configured: false, keySource: null, keyHint: null, canStoreKey: false, folders: [], selected: [],
}

/** Depth-first order so child folders sit under their parent. */
function withDepth(folders: Folder[]): { folder: Folder; depth: number }[] {
  const ids = new Set(folders.map((f) => f.id))
  const children = new Map<string | null, Folder[]>()
  for (const f of folders) {
    const parent = f.parentFolderId && ids.has(f.parentFolderId) ? f.parentFolderId : null
    children.set(parent, [...(children.get(parent) ?? []), f])
  }
  const out: { folder: Folder; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const f of children.get(parent) ?? []) {
      out.push({ folder: f, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export function GranolaFoldersEditor() {
  const [data, setData] = useState<FoldersResponse | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [initial, setInitial] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const [keyInput, setKeyInput] = useState('')
  const [editingKey, setEditingKey] = useState(false)
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyStatus, setKeyStatus] = useState<string | null>(null)

  function load() {
    return fetch('/api/settings/granola')
      .then((res) => res.json() as Promise<FoldersResponse>)
      .then((json) => {
        const sel = new Set(json.selected.map((id) => id.toLowerCase()))
        setData(json)
        setSelected(sel)
        setInitial(sel)
      })
      .catch(() => setData({ ...EMPTY, error: 'Could not load Granola settings.' }))
  }

  useEffect(() => {
    load()
  }, [])

  async function saveKey() {
    setKeyBusy(true)
    setKeyStatus(null)
    try {
      const res = await fetch('/api/settings/granola', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: keyInput }),
      })
      const json = await res.json()
      if (!res.ok) {
        setKeyStatus(json.error ?? 'Could not save the key')
        return
      }
      setKeyInput('')
      setEditingKey(false)
      setKeyStatus('Key verified and saved (encrypted).')
      await load()
    } catch {
      setKeyStatus('Could not save the key')
    } finally {
      setKeyBusy(false)
    }
  }

  async function removeKey() {
    setKeyBusy(true)
    setKeyStatus(null)
    try {
      await fetch('/api/settings/granola', { method: 'DELETE' })
      setKeyStatus('Key removed from Distill.')
      await load()
    } finally {
      setKeyBusy(false)
    }
  }

  const rows = useMemo(() => withDepth(data?.folders ?? []), [data])
  const dirty =
    selected.size !== initial.size || [...selected].some((id) => !initial.has(id))

  function toggle(id: string) {
    const key = id.toLowerCase()
    setStatus(null)
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function save() {
    if (!data) return
    setSaving(true)
    setStatus(null)
    try {
      const folderIds = data.folders.filter((f) => selected.has(f.id.toLowerCase())).map((f) => f.id)
      const res = await fetch('/api/settings/granola', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderIds }),
      })
      const json = await res.json()
      if (!res.ok) {
        setStatus(json.error ?? 'Save failed')
      } else {
        setInitial(new Set(selected))
        setStatus('Saved. Newly switched-on folders import their last 14 days on the next sync.')
      }
    } catch {
      setStatus('Save failed')
    } finally {
      setSaving(false)
    }
  }

  if (!data) return <p className="text-xs text-muted">Loading…</p>

  const keyPanel = (
    <div className="rounded-lg border border-edge-dim bg-canvas p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted">
          <span className="font-medium text-dim">API key: </span>
          {data.keySource === 'settings' && <>{data.keyHint} <span className="text-dim">(saved in Distill, encrypted)</span></>}
          {data.keySource === 'env' && <>{data.keyHint} <span className="text-dim">(from GRANOLA_API_KEY)</span></>}
          {data.keySource === null && <span>not connected</span>}
        </div>
        {!editingKey && (
          <div className="flex gap-2">
            {data.canStoreKey && (
              <button
                type="button"
                onClick={() => { setEditingKey(true); setKeyStatus(null) }}
                className="rounded-md border border-edge px-2 py-1 text-xs text-dim hover:bg-panel-alt hover:text-ink"
              >
                {data.keySource === 'settings' ? 'Replace' : 'Add key'}
              </button>
            )}
            {data.keySource === 'settings' && (
              <button
                type="button"
                onClick={removeKey}
                disabled={keyBusy}
                className="rounded-md border border-edge px-2 py-1 text-xs text-dim hover:bg-panel-alt hover:text-sig-high disabled:opacity-50"
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      {editingKey && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="grn_..."
            className="min-w-0 flex-1 rounded-md border border-edge bg-panel px-2 py-1.5 font-mono text-xs text-ink"
          />
          <button
            type="button"
            onClick={saveKey}
            disabled={keyBusy || !keyInput.trim()}
            className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
          >
            {keyBusy ? 'Verifying…' : 'Verify & save'}
          </button>
          <button
            type="button"
            onClick={() => { setEditingKey(false); setKeyInput('') }}
            className="text-xs text-muted hover:text-ink"
          >
            Cancel
          </button>
        </div>
      )}

      {!data.canStoreKey && (
        <p className="mt-2 text-[11px] text-dim">
          To save keys in Distill, set <code className="rounded bg-panel-alt px-1">SECRETS_ENCRYPTION_KEY</code>{' '}
          so they are encrypted at rest. Until then, use the GRANOLA_API_KEY environment variable.
        </p>
      )}
      {keyStatus && <p className="mt-2 text-xs text-muted">{keyStatus}</p>}
    </div>
  )

  let folderPanel: React.ReactNode
  if (!data.configured) {
    folderPanel = null
  } else if (data.error) {
    folderPanel = <p className="text-xs text-sig-high">{data.error}</p>
  } else if (rows.length === 0) {
    folderPanel = <p className="text-xs text-muted">No folders found. Create a folder in Granola, then reload.</p>
  }

  if (folderPanel !== undefined) {
    return (
      <div className="space-y-3">
        {keyPanel}
        {folderPanel}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {keyPanel}
      <ul className="divide-y divide-edge-dim rounded-lg border border-edge-dim">
        {rows.map(({ folder, depth }) => {
          const on = selected.has(folder.id.toLowerCase())
          return (
            <li key={folder.id}>
              <label
                className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-panel-alt"
                style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}
              >
                <span className="text-sm text-ink">{folder.name}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Import notes from ${folder.name}`}
                  onClick={() => toggle(folder.id)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    on ? 'bg-accent' : 'bg-edge'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      on ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </label>
            </li>
          )
        })}
      </ul>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
        <span className="text-xs text-muted">
          {status ?? `${selected.size} folder${selected.size === 1 ? '' : 's'} selected`}
        </span>
      </div>
    </div>
  )
}
