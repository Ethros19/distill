'use client'

import { useState } from 'react'
import { CloseIcon, inputClass, useDialog } from './useDialog'

export interface AccountRowData {
  id: string
  name: string
  domains: string[]
  arr: number | null
  tier: string | null
  notes: string | null
  inputCount: number
}

function syncSummary(data: { relinked?: number; signalsUpdated?: number }): string {
  const parts: string[] = []
  if (data.relinked) parts.push(`${data.relinked} input${data.relinked === 1 ? '' : 's'} relinked`)
  if (data.signalsUpdated) parts.push(`${data.signalsUpdated} signal${data.signalsUpdated === 1 ? '' : 's'} re-weighted`)
  return parts.length > 0 ? ` ${parts.join(', ')}.` : ''
}

export function AccountFormModal({
  open,
  account,
  currency,
  onClose,
  onSaved,
}: {
  open: boolean
  account?: AccountRowData
  currency: string
  onClose: () => void
  onSaved: (summary: string) => void
}) {
  const { ref, onBackdropClick } = useDialog(open, onClose)
  // Mounted fresh each time it opens (see AccountsClient), so state starts from the account
  const [name, setName] = useState(account?.name ?? '')
  const [domains, setDomains] = useState(account?.domains.join(', ') ?? '')
  const [arr, setArr] = useState(account?.arr != null ? String(account.arr) : '')
  const [tier, setTier] = useState(account?.tier ?? '')
  const [notes, setNotes] = useState(account?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const body = {
      name: name.trim(),
      domains: domains.trim(),
      arr: arr.trim() || null,
      tier: tier.trim() || null,
      notes: notes.trim() || null,
    }
    try {
      const res = await fetch(account ? `/api/accounts/${account.id}` : '/api/accounts', {
        method: account ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Could not save the account')
        return
      }
      onClose()
      onSaved(`${account ? 'Saved' : 'Added'} ${body.name}.${syncSummary(data)}`)
    } catch {
      setError('Could not save the account')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={ref}
      onClick={onBackdropClick}
      className="m-auto w-full max-w-lg rounded-xl border border-edge bg-panel p-0 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <form onSubmit={handleSubmit} className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg text-ink">{account ? 'Edit account' : 'Add account'}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="account-name" className="block text-xs text-dim">
              Name
            </label>
            <input
              id="account-name"
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Corp"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="account-domains" className="block text-xs text-dim">
              Email domains
            </label>
            <input
              id="account-domains"
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
              placeholder="acme.com, acme.io"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-muted">
              Feedback from these domains (and their subdomains) is linked to this account. Shared providers like
              gmail.com aren&rsquo;t allowed.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="account-arr" className="block text-xs text-dim">
                ARR ({currency})
              </label>
              <input
                id="account-arr"
                inputMode="decimal"
                value={arr}
                onChange={(e) => setArr(e.target.value)}
                placeholder="120k"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="account-tier" className="block text-xs text-dim">
                Tier (optional)
              </label>
              <input
                id="account-tier"
                maxLength={50}
                value={tier}
                onChange={(e) => setTier(e.target.value)}
                placeholder="Enterprise"
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label htmlFor="account-notes" className="block text-xs text-dim">
              Notes (optional)
            </label>
            <textarea
              id="account-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        {error && <p className="mt-3 text-sm text-sig-high">{error}</p>}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving…' : account ? 'Save changes' : 'Add account'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
