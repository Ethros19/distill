'use client'

import Link from 'next/link'
import { useState } from 'react'

interface SyncResult {
  folders: number
  imported: number
  skipped: number
  errors: string[]
  more: boolean
}

export function GranolaSyncButton() {
  const [state, setState] = useState<'idle' | 'syncing'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  async function sync() {
    setState('syncing')
    setMessage(null)
    try {
      const res = await fetch('/api/intake/granola', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setMessage(data.error ?? 'Sync failed')
      } else {
        const r = data as SyncResult
        if (r.folders === 0) {
          setMessage('No folders selected yet. Choose them in Settings.')
          return
        }
        const parts = [`${r.imported} new call${r.imported === 1 ? '' : 's'} imported`]
        if (r.errors.length) parts.push(`${r.errors.length} failed`)
        if (r.more) parts.push('more waiting, sync again')
        setMessage(parts.join(' · '))
      }
    } catch {
      setMessage('Sync failed')
    } finally {
      setState('idle')
    }
  }

  return (
    <div className="mt-3 flex items-center gap-3">
      <button
        type="button"
        onClick={sync}
        disabled={state === 'syncing'}
        className="rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
      >
        {state === 'syncing' ? 'Syncing…' : 'Sync now'}
      </button>
      <Link href="/dashboard/settings#granola" className="text-xs font-medium text-accent hover:text-ink">
        Choose folders
      </Link>
      {message && <span className="text-xs text-muted">{message}</span>}
    </div>
  )
}
