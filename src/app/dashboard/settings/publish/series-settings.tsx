'use client'

import { useState } from 'react'
import { ICON_NAMES, type Icon } from '@/lib/graphic-icons'
import { SERIES_MAX, seriesOption, type Series } from '@/lib/series'
import { Drawing, SeriesTile, spoken } from '../../components/series-tile'

const FIELD = 'w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent'
/** What new ones start with, each different */
const FIRST: Icon[] = ['banknote', 'newspaper', 'cpu', 'trending-up']

function IconGrid({ picked, pick }: { picked: Icon; pick: (icon: Icon) => void }) {
  const [search, setSearch] = useState('')
  const found = ICON_NAMES.filter((icon) => spoken(icon).includes(search.trim().toLowerCase()))
  return (
    <div className="space-y-2">
      <input type="search" aria-label="Find an icon" value={search} placeholder="Find an icon, such as money or chart" onChange={(e) => setSearch(e.target.value)} className={FIELD} />
      <div role="group" aria-label="Icons" className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 overflow-y-auto rounded-lg border border-edge p-1">
        {found.map((icon) => (
          <button key={icon} type="button" aria-label={spoken(icon)} title={spoken(icon)} aria-pressed={icon === picked} onClick={() => pick(icon)} className={`flex size-11 items-center justify-center rounded-md ${icon === picked ? 'bg-accent text-white' : 'text-dim hover:bg-panel-alt hover:text-ink'}`}><Drawing icon={icon} /></button>
        ))}
        {found.length === 0 && <p className="col-span-full p-2 text-sm text-dim">No icon has that name. Try another word.</p>}
      </div>
    </div>
  )
}

/** The kinds of issue, each with the icon that readers learn to look for */
export function SeriesSettings({ series, brand, onChange }: { series: Series[]; brand: string; onChange: (series: Series[]) => void }) {
  /** The one whose icon is being chosen */
  const [open, setOpen] = useState<string | null>(null)
  const change = (id: string, patch: Partial<Series>) => onChange(series.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  return (
    <div className="space-y-4">
      <p className="text-sm text-dim">Kinds of issue that take turns. Each has an icon and a name at the top of its emails, on your web page and on its LinkedIn pictures, so readers learn which ones they like.</p>
      {series.length > 0 && (
        <ul className="space-y-3">
          {series.map((s, n) => {
            const title = s.name || `series ${n + 1}`
            return (
              <li key={s.id} className="space-y-3 rounded-lg border border-edge p-3">
                <div className="flex items-center gap-3">
                  <button type="button" aria-label={`Change the icon of ${title}`} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)} className="shrink-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><SeriesTile {...seriesOption(s, brand)} large /></button>
                  <label className="min-w-0 flex-1">
                    <span className="mb-1 block text-xs font-medium text-dim">Name</span>
                    <input value={s.name} maxLength={30} placeholder="Such as Finance" onChange={(e) => change(s.id, { name: e.target.value })} className={FIELD} />
                  </label>
                </div>
                {open === s.id && <IconGrid picked={s.icon} pick={(icon) => change(s.id, { icon })} />}
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-dim">What belongs in it</span>
                  <textarea rows={2} maxLength={300} value={s.about} placeholder="Budgets, prices, and who pays for what" onChange={(e) => change(s.id, { about: e.target.value })} className={FIELD} />
                  <span className="mt-1 block text-xs text-muted">Distill picks themes by this. Readers don&apos;t see it.</span>
                </label>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <label className="flex items-center gap-2 text-dim">
                    <input type="color" value={s.color ?? brand} onChange={(e) => change(s.id, { color: e.target.value })} className="h-9 w-11 cursor-pointer rounded border border-edge bg-canvas p-1" />
                    {s.color ? 'Its own colour' : 'Your brand colour'}
                  </label>
                  {s.color && <button type="button" onClick={() => change(s.id, { color: null })} className="py-1 text-accent hover:text-ink">Use brand colour</button>}
                  <button type="button" aria-label={`Remove ${title}`} onClick={() => onChange(series.filter((o) => o.id !== s.id))} className="ml-auto py-1 text-dim hover:text-sig-high">Remove</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {series.length < SERIES_MAX && (
        <button type="button" onClick={() => onChange([...series, { id: crypto.randomUUID().slice(0, 8), name: '', about: '', icon: FIRST.find((icon) => !series.some((s) => s.icon === icon)) ?? 'star', color: null }])} className={SECONDARY}>Add a series</button>
      )}
      {series.length > 0 && <p className="text-xs text-muted">Issues that already went out keep the name and icon they had.</p>}
    </div>
  )
}
