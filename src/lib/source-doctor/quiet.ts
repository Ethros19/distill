const DAY = 24 * 60 * 60 * 1000

/** Nobody is called quiet before this, so a holiday break passes */
export const QUIET_DAYS = 30
/** How many of its usual gaps a publication may miss */
const MISSED_GAPS = 4
/** Too few articles to know its rhythm */
const UNKNOWN_RHYTHM_DAYS = 90
/** Its rhythm now, not years ago */
const RECENT_GAPS = 12

export interface Rhythm {
  last: Date
  /** Days it usually leaves between articles. Null with too few to tell. */
  usualGap: number | null
  quiet: boolean
}

/** Judged by a publication's own habits: a month without news is normal for some and not for others */
export function rhythmOf(dates: Date[], now = Date.now()): Rhythm | null {
  // Some feeds date an event in the future. Several articles on one day count once.
  const days = [...new Set(dates.map((d) => d.getTime()).filter((t) => t <= now).map((t) => Math.floor(t / DAY)))].sort((a, b) => b - a)
  if (days.length === 0) return null
  const gaps = days.slice(1, RECENT_GAPS + 1).map((day, i) => days[i] - day).sort((a, b) => a - b)
  const usualGap = gaps.length >= 2 ? gaps[Math.floor(gaps.length / 2)] : null
  const allowed = usualGap === null ? UNKNOWN_RHYTHM_DAYS : Math.max(QUIET_DAYS, usualGap * MISSED_GAPS)
  return { last: new Date(days[0] * DAY), usualGap, quiet: now / DAY - days[0] > allowed }
}

export function everyDays(gap: number): string {
  if (gap <= 1) return 'every day'
  if (gap >= 6 && gap <= 8) return 'every week'
  return `every ${gap} days`
}
