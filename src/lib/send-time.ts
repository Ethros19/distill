/** When the newsletter goes out. Signals goes to the team on Monday, right after the synthesis. Safe to import from client components. */

const ZONE = 'America/New_York'
const DAY = 'Tuesday'
const HOUR = 9
export const SEND_TIME = '9am New York time'
export const SEND_WHEN = `${DAY} at ${SEND_TIME}`
/** When Signals goes out */
export const SIGNALS_WHEN = 'Monday, right after the weekly synthesis'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS

/** How often the newsletter goes out. Signals is weekly either way. */
export interface Rhythm {
  /** In weeks */
  every: 1 | 2
  /** The Monday of a week that has an issue, such as "2027-01-04", to count from */
  start: string
}

/** Weeks start on Monday. 1 January 1970 was a Thursday. */
const weekOf = (at: Date) => Math.floor((at.getTime() / DAY_MS + 3) / 7)
const mondayOf = (at: Date) => (weekOf(at) * 7 - 3) * DAY_MS
const startWeek = ({ start }: Rhythm) => weekOf(new Date(start || 0))

/** Whether the week of this day has an issue */
export const isIssueWeek = (at: Date, rhythm: Rhythm) => (weekOf(at) - startWeek(rhythm)) % rhythm.every === 0

/** The weeks of news in an issue written on this day. The first one after a change follows a weekly one. */
export const weeksCovered = (at: Date, rhythm: Rhythm): number => (isIssueWeek(at, rhythm) && weekOf(at) > startWeek(rhythm) ? rhythm.every : 1)

/** Where the news in an issue starts, for a run that read from periodStart */
export const newsStart = ({ periodStart, periodEnd }: { periodStart: Date; periodEnd: Date }, rhythm: Rhythm) => new Date(periodStart.getTime() - (weeksCovered(periodEnd, rhythm) - 1) * WEEK_MS)

/** True during the hour the newsletter goes out, in summer and winter time */
export function isSendHour(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  return part('weekday') === DAY && Number(part('hour')) === HOUR
}

/** The next weekly synthesis: Mondays at 07:00 UTC, as in vercel.json */
export function nextSynthesis(now: Date): number {
  const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((8 - now.getUTCDay()) % 7), 7)
  return monday > now.getTime() ? monday : monday + WEEK_MS
}

/** The next weekly synthesis that starts an issue */
export function nextIssue(now: Date, rhythm: Rhythm): Date {
  let at = nextSynthesis(now)
  while (!isIssueWeek(new Date(at), rhythm)) at += WEEK_MS
  return new Date(at)
}

/** Such as "Monday 18 January". In two parts, since browsers and servers disagree on a comma between them. */
export const dayLabel = (at: Date, length: 'long' | 'short' = 'long') =>
  `${at.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: length })} ${at.toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: length })}`

/** The next two weeks whose newsletter can still go out on time, to start counting from */
export function startChoices(now: Date): { start: string; label: string }[] {
  let at = Math.floor(now.getTime() / HOUR_MS + 1) * HOUR_MS
  while (!isSendHour(new Date(at))) at += HOUR_MS
  return [at, at + WEEK_MS].map((send) => ({ start: new Date(mondayOf(new Date(send))).toISOString().slice(0, 10), label: dayLabel(new Date(send)) }))
}

/** The days to post on LinkedIn between one issue and the next. days: 0 is Sunday. */
export function postDates(issue: Date, days: number[], rhythm: Rhythm): Date[] {
  const monday = mondayOf(issue)
  const weeks = Math.max(1, weekOf(nextIssue(new Date(monday + DAY_MS), rhythm)) - weekOf(issue))
  return Array.from({ length: weeks * 7 }, (_, n) => new Date(monday + n * DAY_MS)).filter((day) => days.includes(day.getUTCDay()))
}

/** When a draft approved now goes out. Null when a newer draft is written before then. */
export function nextSend(now: Date, rhythm: Rhythm): Date | null {
  const until = nextIssue(now, rhythm).getTime()
  for (let at = Math.floor(now.getTime() / HOUR_MS + 1) * HOUR_MS; at < until; at += HOUR_MS) {
    if (isSendHour(new Date(at))) return new Date(at)
  }
  return null
}

/** Such as "Tuesday, 29 December at 9am New York time" */
export const sendLabel = (at: Date) => `${at.toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' })} at ${SEND_TIME}`

/** An email that went out or is scheduled */
export interface Send {
  name: string
  at: string
}

const gap = (at: Date, send: { at: string }) => Math.abs(Date.parse(send.at) - at.getTime())

/** The one closest to this time, when that is less than a day away */
export const closeSend = (at: Date, sends: Send[]): Send | null => sends.filter((s) => gap(at, s) < DAY_MS).sort((a, b) => gap(at, a) - gap(at, b))[0] ?? null

/** The regular issue's usual time, when that is still to come and less than a day from this one. weekly: when the current one goes or went out. After that week's synthesis, it is the one for that week. */
export function closeUsual(at: Date, weekly: string | null, rhythm: Rhythm, now = new Date()): Date | null {
  const first = Math.floor((at.getTime() - DAY_MS) / HOUR_MS + 1) * HOUR_MS
  for (let hour = first; hour < at.getTime() + DAY_MS; hour += HOUR_MS) {
    const slot = new Date(hour)
    if (isSendHour(slot)) return isIssueWeek(slot, rhythm) && hour > now.getTime() && !(weekly && Date.parse(weekly) >= Date.UTC(slot.getUTCFullYear(), slot.getUTCMonth(), slot.getUTCDate() - 1, 7)) ? slot : null
  }
  return null
}
