'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatRevenue } from '@/lib/accounts'
import { AccountFormModal, type AccountRowData } from './AccountFormModal'
import { ImportAccountsModal } from './ImportAccountsModal'

type SortKey = 'name' | 'arr' | 'inputs'

export function AccountsClient({
  accounts,
  currency,
  linkedInputs,
  totalInputs,
  weightedSignals,
}: {
  accounts: AccountRowData[]
  currency: string
  linkedInputs: number
  totalInputs: number
  weightedSignals: number
}) {
  const router = useRouter()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<AccountRowData | undefined>(undefined)
  const [importOpen, setImportOpen] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>('arr')
  const [filter, setFilter] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const totalArr = useMemo(() => accounts.reduce((sum, a) => sum + (a.arr ?? 0), 0), [accounts])

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const rows = q
      ? accounts.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.domains.some((d) => d.includes(q)) ||
            (a.tier ?? '').toLowerCase().includes(q),
        )
      : accounts
    return [...rows].sort((a, b) => {
      if (sortKey === 'arr') return (b.arr ?? -1) - (a.arr ?? -1) || a.name.localeCompare(b.name)
      if (sortKey === 'inputs') return b.inputCount - a.inputCount || a.name.localeCompare(b.name)
      return a.name.localeCompare(b.name)
    })
  }, [accounts, filter, sortKey])

  function openAdd() {
    setEditing(undefined)
    setFormOpen(true)
  }

  function openEdit(account: AccountRowData) {
    setEditing(account)
    setFormOpen(true)
  }

  async function handleDelete(account: AccountRowData) {
    const linked = account.inputCount
    const ok = window.confirm(
      `Delete ${account.name}?` +
        (linked > 0
          ? ` Its ${linked} linked input${linked === 1 ? '' : 's'} will be unlinked and matched again automatically.`
          : ''),
    )
    if (!ok) return
    setDeletingId(account.id)
    setMessage(null)
    try {
      const res = await fetch(`/api/accounts/${account.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setMessage(data.error || `Couldn't delete ${account.name}`)
        return
      }
      router.refresh()
    } catch {
      setMessage(`Couldn't delete ${account.name}`)
    } finally {
      setDeletingId(null)
    }
  }

  function handleSaved(summary: string) {
    setMessage(summary)
    router.refresh()
  }

  return (
    <>
      {/* Header */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-xl tracking-tight text-ink">Accounts</h2>
            <span className="rounded bg-edge px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted">
              Data
            </span>
            <span className="text-sm text-muted">
              {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
              {totalArr > 0 && <> &middot; {formatRevenue(totalArr, currency)} ARR</>}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="rounded-lg border border-edge px-3 py-1.5 text-sm font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
            >
              Import CSV
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-canvas transition-opacity hover:opacity-90"
            >
              Add account
            </button>
          </div>
        </div>
        <p className="text-sm text-dim">
          Feedback from an account&rsquo;s email domains is linked to it, and signals are ranked by how many
          accounts and how much ARR sit behind their evidence. {linkedInputs} of {totalInputs} input
          {totalInputs === 1 ? '' : 's'} linked &middot; {weightedSignals} signal{weightedSignals === 1 ? '' : 's'}{' '}
          weighted.{' '}
          <Link href="/dashboard/signals?sort=revenue" className="text-accent transition-colors hover:text-ink">
            Signals by revenue &rarr;
          </Link>
        </p>
      </div>

      {message && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-edge bg-panel-alt px-4 py-2.5 text-sm text-dim">
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="text-xs text-muted transition-colors hover:text-ink"
            aria-label="Dismiss"
          >
            Dismiss
          </button>
        </div>
      )}

      {accounts.length > 0 ? (
        <div className="rounded-xl border border-edge bg-panel">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-edge px-4 py-3">
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by name, domain or tier"
              aria-label="Filter accounts"
              className="w-full max-w-xs rounded-lg border border-edge bg-canvas px-3 py-1.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <div className="flex items-center gap-2 text-xs text-muted">
              <span>Sort</span>
              {(
                [
                  ['arr', 'ARR'],
                  ['inputs', 'Inputs'],
                  ['name', 'Name'],
                ] as [SortKey, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortKey(key)}
                  aria-pressed={sortKey === key}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    sortKey === key ? 'bg-panel-alt text-ink' : 'hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-edge text-left text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2 font-medium">Account</th>
                  <th className="px-4 py-2 font-medium">Domains</th>
                  <th className="px-4 py-2 font-medium">Tier</th>
                  <th className="px-4 py-2 text-right font-medium">ARR</th>
                  <th className="px-4 py-2 text-right font-medium">Inputs</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map((account) => (
                  <tr key={account.id} className="border-b border-edge-dim last:border-0">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-ink">{account.name}</div>
                      {account.notes && <div className="mt-0.5 line-clamp-1 text-xs text-muted">{account.notes}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-dim">
                      {account.domains.length > 0 ? account.domains.join(', ') : <span className="text-muted">None</span>}
                    </td>
                    <td className="px-4 py-2.5 text-dim">{account.tier ?? <span className="text-muted">—</span>}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-dim">
                      {formatRevenue(account.arr, currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-dim">{account.inputCount}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(account)}
                          className="rounded-md px-2 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(account)}
                          disabled={deletingId === account.id}
                          className="rounded-md px-2 py-1 text-xs font-medium text-dim transition-colors hover:bg-sig-high/10 hover:text-sig-high disabled:opacity-50"
                        >
                          {deletingId === account.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-sm italic text-muted">
                      No accounts match &ldquo;{filter}&rdquo;
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-edge px-6 py-12 text-center">
          <p className="text-sm text-dim">No accounts yet.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Add your customers with their email domains and ARR, or import a CSV export from your CRM. Feedback
            from those domains is linked automatically and signals are re-ranked by the revenue behind them.
          </p>
        </div>
      )}

      {/* Mounted only while open so each opening starts from fresh state */}
      {formOpen && (
        <AccountFormModal
          open
          account={editing}
          currency={currency}
          onClose={() => setFormOpen(false)}
          onSaved={handleSaved}
        />
      )}
      {importOpen && (
        <ImportAccountsModal open onClose={() => setImportOpen(false)} onImported={handleSaved} />
      )}
    </>
  )
}
