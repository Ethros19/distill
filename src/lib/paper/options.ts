import { z } from 'zod'

/** What a workspace decides about its daily paper. Safe to import from client components. */

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export const MAX_READERS = 20

const isZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export const PaperOptionsSchema = z.object({
  on: z.boolean().default(false),
  name: z.string().trim().min(1, 'Give the paper a name.').max(40, 'Use 40 characters at most for the name.').default('The Daily'),
  readers: z
    .array(z.string().trim().toLowerCase().pipe(z.email('Check the email addresses.')))
    .max(MAX_READERS, `The paper can go to ${MAX_READERS} people at most.`)
    .transform((all) => [...new Set(all)])
    .default([]),
  /** Who reads it first. The others only get it once somebody sends it. Empty: it goes out by itself. */
  reviewer: z.string().trim().toLowerCase().pipe(z.union([z.literal(''), z.email('Check the address of who reads it first.')])).default(''),
  /** 0 is Sunday */
  days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one day.').transform((all) => [...new Set(all)].sort()).default([1, 2, 3, 4, 5]),
  hour: z.number().int().min(0).max(23).default(7),
  timeZone: z.string().refine(isZone, 'Choose a time zone from the list.').default('UTC'),
  /** Names of the states in the work tracker where something waits for a person */
  waiting: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
})
export type PaperOptions = z.infer<typeof PaperOptionsSchema>

/** 7 is "7 AM" */
export const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`

/** Such as "Monday to Friday", or each day by name */
export function daysLabel(days: number[]): string {
  if (days.length === 7) return 'Every day'
  const run = days.length > 2 && days.every((d, i) => i === 0 || d === days[i - 1] + 1)
  return run ? `${DAYS[days[0]]} to ${DAYS[days.at(-1)!]}` : days.map((d) => DAYS[d]).join(', ')
}
