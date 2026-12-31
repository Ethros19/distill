import { ICONS, type Icon } from '@/lib/graphic-icons'
import type { SeriesOption } from '@/lib/series'

/** The names in the library are English words */
export const spoken = (icon: Icon) => icon.replace(/-\d+$/, '').replace(/-/g, ' ')

export const Drawing = ({ icon, className = 'size-6' }: { icon: Icon; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} dangerouslySetInnerHTML={{ __html: ICONS[icon] }} />
)

/** The icon on its colour, as readers see it */
export const SeriesTile = ({ icon, color, ink, large = false }: Pick<SeriesOption, 'icon' | 'color' | 'ink'> & { large?: boolean }) => (
  <span style={{ backgroundColor: color, color: ink }} className={`inline-flex shrink-0 items-center justify-center ${large ? 'size-12 rounded-xl' : 'size-6 rounded-md'}`}><Drawing icon={icon} className={large ? 'size-7' : 'size-4'} /></span>
)

export const SeriesTag = ({ series }: { series: SeriesOption | undefined }) =>
  series ? <span className="flex items-center gap-2 text-sm text-dim"><SeriesTile {...series} />{series.name}</span> : null
