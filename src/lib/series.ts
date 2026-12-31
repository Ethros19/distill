import { z } from 'zod'
import { ICON_NAMES, type Icon } from './graphic-icons'
import { textOn } from './text-on'

/**
 * The kinds of issue a company sends, such as "Finance" and "Technology". Each
 * issue belongs to one, and carries its icon and name in the email, on the web
 * page and on LinkedIn, so readers learn which ones they like. Safe to import
 * from client components.
 */

/** With more, readers can't learn them, and each comes round too seldom */
export const SERIES_MAX = 4

export const SeriesId = z.string().regex(/^[a-z0-9-]{1,40}$/)

export const SeriesSchema = z.object({
  id: SeriesId,
  name: z.string().trim().min(1, 'Give each series a name.').max(30),
  /** What belongs in it, for the AI. Readers never see this. */
  about: z.string().trim().max(300).default(''),
  icon: z.enum(ICON_NAMES),
  /** Null for the company's colour */
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour').nullable().default(null),
})
export type Series = z.infer<typeof SeriesSchema>

/** What readers see of it. A copy, so a change in the settings doesn't change what went out. */
export interface SeriesMark {
  name: string
  color: string
  /** The address of its icon */
  icon?: string
}

/** To choose from in the dashboard, with its colours worked out */
export interface SeriesOption {
  id: string
  name: string
  icon: Icon
  color: string
  /** Reads well on that colour */
  ink: string
}
export const seriesOption = ({ id, name, icon, color }: Series, brand: string): SeriesOption => ({ id, name, icon, color: color ?? brand, ink: textOn(color ?? brand) })
export const seriesOptions = ({ look, newsletter }: { look: { color: string }; newsletter: { series: Series[] } }): SeriesOption[] => newsletter.series.map((s) => seriesOption(s, look.color))

/** Whose turn it is comes first: one that has never been used, then the one that waited longest. used: the ids of earlier issues, newest first. */
export function inTurn(series: Series[], used: string[]): Series[] {
  const waited = ({ id }: Series) => (used.includes(id) ? used.indexOf(id) : used.length)
  return [...series].sort((a, b) => waited(b) - waited(a))
}
