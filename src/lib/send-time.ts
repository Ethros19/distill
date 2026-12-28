/** When the newsletter goes out. Signals goes to the team on Monday, right after the synthesis. Safe to import from client components. */

const ZONE = 'America/New_York'
const DAY = 'Tuesday'
const HOUR = 9
export const SEND_TIME = '9am New York time'
export const SEND_WHEN = `${DAY} at ${SEND_TIME}`
/** When Signals goes out */
export const SIGNALS_WHEN = 'Monday, right after the weekly synthesis'

const HOUR_MS = 60 * 60 * 1000

/** True during the hour the newsletter goes out, in summer and winter time */
export function isSendHour(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now)
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  return part('weekday') === DAY && Number(part('hour')) === HOUR
}

/** The next weekly synthesis: Mondays at 07:00 UTC, as in vercel.json */
function nextSynthesis(now: Date): number {
  const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((8 - now.getUTCDay()) % 7), 7)
  return monday > now.getTime() ? monday : monday + 7 * 24 * HOUR_MS
}

/** When a draft approved now goes out. Null when a newer draft is written before then. */
export function nextSend(now: Date): Date | null {
  const until = nextSynthesis(now)
  for (let at = Math.floor(now.getTime() / HOUR_MS + 1) * HOUR_MS; at < until; at += HOUR_MS) {
    if (isSendHour(new Date(at))) return new Date(at)
  }
  return null
}

/** Such as "Tuesday, 29 December at 9am New York time" */
export const sendLabel = (at: Date) => `${at.toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' })} at ${SEND_TIME}`
