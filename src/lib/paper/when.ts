import type { PaperOptions } from './options'

/** Which day a paper is for, what it covers and when it goes out */

/** Work after midnight counts for the evening before */
export const DAY_STARTS = 4
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** The job runs once a day, so each send time falls in the reach of exactly one run */
const LATE = 3 * HOUR

type Schedule = Pick<PaperOptions, 'days' | 'hour' | 'timeZone'>

export interface Edition {
  /** The day on the front page, as YYYY-MM-DD */
  day: string
  /** It covers from here... */
  from: Date
  /** ...to here */
  to: Date
  /** How many days that is: 3 on a Monday when there is no paper at the weekend */
  span: number
}

function local(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') }
}

/** A calendar day so many days from the one at this moment, as YYYY-MM-DD */
const dayFrom = (at: Date, timeZone: string, days: number) => {
  const { year, month, day } = local(at, timeZone)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

const move = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10)

/** When a clock there shows this time */
export function clock(day: string, timeZone: string, hour: number, minute = 0): Date {
  const wanted = Date.parse(day) + hour * HOUR + minute * 60_000
  const shown = (at: number) => {
    const p = local(new Date(at), timeZone)
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  }
  // Twice, for when the clocks change between the guess and the answer
  const first = wanted - (shown(wanted) - wanted)
  return new Date(first - (shown(first) - wanted))
}

const isPaperDay = (day: string, days: number[]) => days.includes(new Date(day).getUTCDay())

/** The paper for this day, made now. It covers everything since the one before, up to 4 AM or to now. */
export function editionFor(day: string, now: Date, { days, timeZone }: Schedule): Edition {
  let span = 1
  while (span < 7 && !isPaperDay(move(day, -span), days)) span++
  const fourAm = clock(day, timeZone, DAY_STARTS)
  if (now >= fourAm) return { day, from: clock(move(day, -span), timeZone, DAY_STARTS), to: fourAm, span }
  const { hour, minute } = local(now, timeZone)
  return { day, from: clock(dayFrom(now, timeZone, -span), timeZone, hour, minute), to: now, span }
}

/** One made by hand is today's */
export const editionNow = (now: Date, schedule: Schedule): Edition => editionFor(dayFrom(now, schedule.timeZone, 0), now, schedule)

/** The paper that today's run is for, and when to send it. Null when there is none. */
export function dueEdition(now: Date, schedule: Schedule): (Edition & { sendAt: Date }) | null {
  for (const ahead of [-1, 0, 1]) {
    const day = dayFrom(now, schedule.timeZone, ahead)
    const sendAt = clock(day, schedule.timeZone, schedule.hour)
    const wait = sendAt.getTime() - now.getTime()
    if (isPaperDay(day, schedule.days) && wait >= -LATE && wait < DAY - LATE) return { ...editionFor(day, now, schedule), sendAt }
  }
  return null
}

const weekday = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' })

/** Such as "Thursday, December 31, 2026" */
export const dateLine = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })

/** What the figures are for: "on Wednesday, against Tuesday" */
export function coverLine({ day, span }: Pick<Edition, 'day' | 'span'>): string {
  return span === 1 ? `on ${weekday(move(day, -1))}, against ${weekday(move(day, -2))}` : `from ${weekday(move(day, -span))} to ${weekday(move(day, -1))}, against the ${span} days before`
}
