import { z } from 'zod'
import { isOutside } from '../public-url'
import type { Edition } from './when'

/**
 * Figures from the company's own product. Its server answers a GET with the
 * JSON below for the time between `from` and `to`. Only totals belong in it.
 */

const label = (max: number) => z.string().trim().min(1).max(max)
/** Three letters, such as USD. Left out for a plain count. */
const currency = z.string().regex(/^[A-Z]{3}$/).optional()

export const TickerSchema = z.object({
  /** Where they come from, such as app.example.com */
  source: label(60),
  /** before: the same figure for the time just before, as long */
  figures: z.array(z.object({ label: label(18), value: z.number(), before: z.number().nullish(), currency })).min(1).max(6),
  /** Drawn as a line. below: a second figure for the same days, as bars under it */
  chart: z
    .object({
      title: label(60),
      currency,
      note: label(200).optional(),
      days: z.array(z.object({ day: z.iso.date(), value: z.number().min(0) })).min(2).max(31),
      below: z.object({ title: label(60), currency, values: z.array(z.number().min(0)).max(31) }).optional(),
    })
    .refine(({ days, below }) => !below || below.values.length === days.length, { path: ['below', 'values'], message: 'there must be one for each day' })
    .optional(),
  table: z.object({ title: label(60), currency, rows: z.array(z.object({ label: label(40), note: label(20).optional(), value: z.number() })).max(10) }).optional(),
  lines: z.array(label(200)).max(4).default([]),
})
export type Ticker = z.infer<typeof TickerSchema>

/** For reasons a person can act on */
export class TickerError extends Error {}

const MAX_BYTES = 100_000

/** The key goes in a header, never in the address, and never to another address */
export async function readTicker(address: string, key: string | null, { from, to }: Pick<Edition, 'from' | 'to'>): Promise<Ticker> {
  if (!address.startsWith('https://') || !(await isOutside(address))) throw new TickerError('The address for your figures has to start with https:// and be public.')
  const url = new URL(address)
  url.searchParams.set('from', from.toISOString())
  url.searchParams.set('to', to.toISOString())
  let res: Response
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, redirect: 'manual', signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new TickerError(`${url.hostname} didn't answer.`)
  }
  if (!res.ok) {
    await res.body?.cancel()
    throw new TickerError(res.status === 401 || res.status === 403 ? `${url.hostname} didn't accept the key.` : `${url.hostname} answered with an error (${res.status || 'redirect'}).`)
  }
  const text = await res.text()
  if (text.length > MAX_BYTES) throw new TickerError(`${url.hostname} sent more than the figures.`)
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    // Reported below
  }
  const parsed = TickerSchema.safeParse(json)
  if (!parsed.success) {
    const [issue] = parsed.error.issues
    throw new TickerError(`The figures from ${url.hostname} aren't in the right format${issue.path.length ? ` (${issue.path.join('.')}: ${issue.message})` : ''}.`)
  }
  return parsed.data
}

export interface Trend {
  /** How many days each half has */
  days: number
  /** A day, on average */
  before: number
  now: number
}

/** The newest half of the days against the half before it. Null when there are too few to call it a trend. */
export function trendOf(values: number[]): Trend | null {
  const days = Math.floor(values.length / 2)
  if (days < 7) return null
  const mean = (part: number[]) => part.reduce((sum, v) => sum + v, 0) / days
  return { days, before: mean(values.slice(-2 * days, -days)), now: mean(values.slice(-days)) }
}

/** $1.09, or 1,204 */
export const amount = (value: number, currency?: string) =>
  currency ? value.toLocaleString('en-US', { style: 'currency', currency, ...(Math.abs(value) >= 1000 ? { maximumFractionDigits: 0 } : {}) }) : value.toLocaleString('en-US', { maximumFractionDigits: 1 })
