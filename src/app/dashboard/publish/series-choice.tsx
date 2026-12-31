import type { SeriesOption } from '@/lib/series'
import { SeriesTile } from '../components/series-tile'

const CHOICE = 'flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent'

/** Which series an issue belongs to. Shows nothing for a company without any. */
export function SeriesChoice({ id, label = 'Series', help, series, value, busy, onChange }: { id: string; label?: string; help?: string; series: SeriesOption[]; value: string | null; busy: boolean; onChange: (id: string | null) => void }) {
  if (series.length === 0) return null
  const choices = [...series, null]
  const known = series.some((s) => s.id === value)
  return (
    <fieldset aria-describedby={help ? `${id}-help` : undefined}>
      <legend className="text-sm font-medium text-ink">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {choices.map((s) => {
          const on = s ? value === s.id : !known
          return (
            <label key={s?.id ?? 'none'} className={`${CHOICE} ${on ? 'border-accent bg-accent-wash font-medium text-ink' : 'border-edge text-dim'} ${busy ? 'opacity-60' : `cursor-pointer ${on ? '' : 'hover:border-accent/40 hover:text-ink'}`}`}>
              <input type="radio" name={id} checked={on} disabled={busy} onChange={() => onChange(s?.id ?? null)} className="sr-only" />
              {s && <SeriesTile {...s} />}
              {s?.name ?? 'None'}
            </label>
          )
        })}
      </div>
      {help && <p id={`${id}-help`} className="mt-1.5 text-sm text-dim">{help}</p>}
    </fieldset>
  )
}
