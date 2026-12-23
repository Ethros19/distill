'use client'

import { useState } from 'react'
import { SPELLINGS, SWAPS_MAX, WORD_MAX, type Spelling, type Wording } from '@/lib/wording'

const FIELD = 'w-full min-w-0 rounded-lg border border-edge-dim bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none'
const EMPTY = { use: '', not: '' }

export function WordingEditor({ initial }: { initial: Wording }) {
  const [spelling, setSpelling] = useState<Spelling>(initial.spelling)
  const [rows, setRows] = useState(initial.swaps.length > 0 ? initial.swaps : [EMPTY])
  const [kept, setKept] = useState(JSON.stringify(initial))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  // Rows left empty are skipped
  const swaps = rows.map((r) => ({ use: r.use.trim(), not: r.not.trim() })).filter((r) => r.use || r.not)
  const current = JSON.stringify({ spelling, swaps })
  const dirty = current !== kept

  function changeRows(next: typeof rows) {
    setRows(next)
    setSaved(false)
  }

  async function save() {
    setError('')
    if (swaps.some((r) => !r.use || !r.not)) return setError('Fill in both words in each row, or clear the row.')
    setSaving(true)
    try {
      const res = await fetch('/api/settings/wording', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: current })
      if (!res.ok) throw new Error()
      setKept(current)
      setSaved(true)
    } catch {
      setError("Couldn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <label className="block text-xs font-medium text-dim">
        Spelling
        <select
          value={spelling}
          onChange={(e) => {
            setSpelling(e.target.value as Spelling)
            setSaved(false)
          }}
          className={`${FIELD} mt-2 block max-w-48 font-normal`}
        >
          {Object.entries(SPELLINGS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>

      <fieldset className="max-w-xl space-y-2">
        <legend className="sr-only">Preferred words</legend>
        <div aria-hidden="true" className="grid grid-cols-[1fr_1fr_4rem] gap-2 text-xs font-medium text-dim">
          <span>Write</span>
          <span>Instead of</span>
        </div>
        {rows.map((row, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_4rem] items-center gap-2">
            {(['use', 'not'] as const).map((key) => (
              <input
                key={key}
                type="text"
                value={row[key]}
                maxLength={WORD_MAX}
                aria-label={`${key === 'use' ? 'Write' : 'Instead of'}, row ${i + 1}`}
                placeholder={i > 0 ? undefined : key === 'use' ? 'e.g. delegates' : 'e.g. attendees'}
                onChange={(e) => changeRows(rows.map((r, n) => (n === i ? { ...r, [key]: e.target.value } : r)))}
                className={FIELD}
              />
            ))}
            <button
              type="button"
              aria-label={`Remove row ${i + 1}`}
              onClick={() => changeRows(rows.length > 1 ? rows.filter((_, n) => n !== i) : [EMPTY])}
              className="text-xs font-medium text-dim hover:text-sig-high"
            >
              Remove
            </button>
          </div>
        ))}
        {rows.length < SWAPS_MAX && (
          <button type="button" onClick={() => changeRows([...rows, EMPTY])} className="text-xs font-medium text-accent hover:text-ink">
            Add a word
          </button>
        )}
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${dirty ? 'bg-accent text-white hover:opacity-90' : 'cursor-not-allowed bg-panel-alt text-muted'}`}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
        {saved && <span role="status" className="text-xs text-sig-low">Saved. New writing will use it.</span>}
        {error && <span role="alert" className="text-xs text-sig-high">{error}</span>}
      </div>
    </div>
  )
}
