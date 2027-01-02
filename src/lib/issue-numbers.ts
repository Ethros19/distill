import { inArray } from 'drizzle-orm'
import type { Resend } from 'resend'
import { allArticles, mayBeSent, type Article } from './article-store'
import { db } from './db'
import { NAME_START, allBroadcasts, type Listed } from './resend'
import { settings } from './schema'

/**
 * The number in the newsletter's masthead. A draft gets the one after the last
 * that went out or is scheduled, and keeps it once it goes. Drafts and tests
 * use none up. The daily paper counts for itself, in lib/paper/store.ts.
 */

/** Which number is printed in which broadcast, by its id */
const NUMBERS = 'newsletter_numbers'
type Numbers = Record<string, number>

async function printed(): Promise<Numbers> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, [NUMBERS]))
  try {
    return JSON.parse(row?.value ?? '{}')
  } catch {
    return {}
  }
}

/** Two at the same moment can lose one. That draft then counts as out of date, and is numbered again before it can go. */
export async function saveNumber(id: string, number: number): Promise<void> {
  const value = JSON.stringify({ ...(await printed()), [id]: number })
  await db.insert(settings).values({ key: NUMBERS, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/** Resend hands a broadcast over within minutes, so one on its way counts as sent */
export const OUT = ['sent', 'sending', 'queued']

/** Its number for each newsletter of Distill's that went out or is scheduled. One from before there were numbers goes by its place in line. Tests and other emails to the same list have none. */
export function numbersOf(broadcasts: Listed[], articles: Article[], kept: Numbers): Map<string, number> {
  const ours = new Set(articles.map((a) => a.broadcastId))
  const inResend = new Set(broadcasts.map((b) => b.id))
  const taken = [
    ...broadcasts.filter((b) => [...OUT, 'scheduled'].includes(b.status) && (ours.has(b.id) || b.name?.startsWith(NAME_START))).map((b) => ({ id: b.id, at: b.sent_at ?? b.scheduled_at })),
    ...articles.flatMap((a) => (a.broadcastId && !inResend.has(a.broadcastId) && (a.sentAt || mayBeSent(a)) ? [{ id: a.broadcastId, at: a.sentAt ?? a.approvedAt }] : [])),
  ]
  // Resend writes its times in a way of its own. One on its way may have none yet, and is the newest.
  const time = (at: string | null | undefined) => (at ? Date.parse(at) : Infinity)
  const numbers = new Map<string, number>()
  let last = 0
  for (const { id } of taken.sort((a, b) => (time(a.at) === time(b.at) ? 0 : time(a.at) < time(b.at) ? -1 : 1))) {
    const number = kept[id] ?? last + 1
    numbers.set(id, number)
    last = Math.max(last, number)
  }
  return numbers
}

export const numbersFor = async (broadcasts: Listed[], articles: Article[]): Promise<Map<string, number>> => numbersOf(broadcasts, articles, await printed())

/** The number that the next newsletter gets */
export async function nextNumber(resend: Resend): Promise<number> {
  const numbers = await numbersFor(await allBroadcasts(resend), await allArticles())
  return Math.max(0, ...numbers.values()) + 1
}

/** Another newsletter went out since this draft was made, or it is from before there were numbers */
export const isMisnumbered = async (resend: Resend, id: string): Promise<boolean> => (await printed())[id] !== (await nextNumber(resend))

/** For a preview, which shouldn't wait for Resend: the one its draft has, or the one after the last draft's */
export async function likelyNumber(id?: string): Promise<number> {
  const numbers = await printed()
  return (id ? numbers[id] : undefined) ?? Math.max(0, ...Object.values(numbers)) + 1
}
