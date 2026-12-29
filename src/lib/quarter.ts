const DAY = 24 * 60 * 60 * 1000
export const WEEK = 7 * DAY

/** "2026-Q4" */
export type Quarter = string

export const isQuarter = (value: unknown): value is Quarter => typeof value === 'string' && /^20\d\d-Q[1-4]$/.test(value)

export function quarterOf(date: Date): Quarter {
  // A week belongs to the quarter its Monday is in
  const monday = mondayOf(date)
  return `${monday.getUTCFullYear()}-Q${Math.floor(monday.getUTCMonth() / 3) + 1}`
}

export function mondayOf(date: Date): Date {
  const day = Math.floor(date.getTime() / DAY)
  // 1 January 1970 was a Thursday
  return new Date((day - ((day + 3) % 7)) * DAY)
}

const startOf = (quarter: Quarter) => new Date(Date.UTC(Number(quarter.slice(0, 4)), (Number(quarter[6]) - 1) * 3, 1))

export function previousQuarter(quarter: Quarter): Quarter {
  return quarterOf(new Date(weeksOf(quarter)[0].getTime() - DAY))
}

/** The Mondays of a quarter, 13 or 14 of them */
export function weeksOf(quarter: Quarter): Date[] {
  const start = startOf(quarter)
  const first = mondayOf(new Date(start.getTime() + 6 * DAY))
  return Array.from({ length: 14 }, (_, i) => new Date(first.getTime() + i * WEEK)).filter((monday) => quarterOf(monday) === quarter)
}

/** The weeks of a quarter that are over */
export const finishedWeeks = (quarter: Quarter, now = new Date()) => weeksOf(quarter).filter((monday) => monday.getTime() + WEEK <= now.getTime())

/** "2026-12-21" */
export const weekId = (monday: Date) => monday.toISOString().slice(0, 10)

/** "Q4 2026" */
export const quarterLabel = (quarter: Quarter) => `${quarter.slice(5)} ${quarter.slice(0, 4)}`
