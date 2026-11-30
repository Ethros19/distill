'use client'

import { useState } from 'react'
import { CloseIcon, inputClass, useDialog } from './useDialog'

const EXAMPLE = `name,domains,arr,tier
Acme Corp,acme.com;acme.io,120000,Enterprise
Globex,globex.com,45k,Growth`

interface ImportResult {
  created: number
  updated: number
  relinked: number
  signalsUpdated: number
  errors: { line: number; message: string }[]
  warnings: { name: string; message: string }[]
}

export function ImportAccountsModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: (summary: string) => void
}) {
  const { ref, onBackdropClick } = useDialog(open, onClose)
  const [csv, setCsv] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 1_000_000) {
      setError('That file is over 1 MB')
      return
    }
    setCsv(await file.text())
    setError(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await fetch('/api/accounts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const lineErrors = Array.isArray(data.errors) && data.errors.length > 0
          ? ` (${data.errors.slice(0, 3).map((x: { line: number; message: string }) => `line ${x.line}: ${x.message}`).join('; ')})`
          : ''
        setError((data.error || 'Import failed') + lineErrors)
        return
      }
      const r = data as ImportResult
      setResult(r)
      const summary =
        `Imported accounts: ${r.created} added, ${r.updated} updated.` +
        (r.relinked ? ` ${r.relinked} input${r.relinked === 1 ? '' : 's'} relinked.` : '') +
        (r.signalsUpdated ? ` ${r.signalsUpdated} signal${r.signalsUpdated === 1 ? '' : 's'} re-weighted.` : '')
      onImported(summary)
      if (r.errors.length === 0 && r.warnings.length === 0) {
        setCsv('')
        onClose()
      }
    } catch {
      setError('Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={ref}
      onClick={onBackdropClick}
      className="m-auto w-full max-w-2xl rounded-xl border border-edge bg-panel p-0 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <form onSubmit={handleSubmit} className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg text-ink">Import accounts from CSV</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <CloseIcon />
          </button>
        </div>

        <p className="mt-2 text-sm text-dim">
          Needs a <code className="font-mono text-xs">name</code> column. Optional columns:{' '}
          <code className="font-mono text-xs">domains</code> (separate several with ; or space),{' '}
          <code className="font-mono text-xs">arr</code> (or <code className="font-mono text-xs">mrr</code>, which is
          multiplied by 12), and <code className="font-mono text-xs">tier</code>. Accounts are matched by name, so
          importing again updates them; blank cells keep what&rsquo;s there.
        </p>

        <div className="mt-4 space-y-3">
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={handleFile}
            className="block text-sm text-dim file:mr-3 file:rounded-lg file:border file:border-edge file:bg-panel-alt file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink"
          />
          <textarea
            rows={8}
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={EXAMPLE}
            aria-label="CSV contents"
            className={`${inputClass} font-mono text-xs`}
          />
        </div>

        {error && <p className="mt-3 text-sm text-sig-high">{error}</p>}

        {result && (result.errors.length > 0 || result.warnings.length > 0) && (
          <div className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-panel-alt p-3 text-xs text-dim">
            {result.errors.map((err, i) => (
              <p key={`e${i}`}>
                Line {err.line}: {err.message}
              </p>
            ))}
            {result.warnings.map((warning, i) => (
              <p key={`w${i}`}>
                {warning.name}: {warning.message}
              </p>
            ))}
          </div>
        )}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="submit"
            disabled={busy || !csv.trim()}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? 'Importing…' : 'Import'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
          >
            {result ? 'Done' : 'Cancel'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
