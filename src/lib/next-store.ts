import { and, eq, inArray } from 'drizzle-orm'
import { db } from './db'
import type { TakeAuthor } from './people'
import { settings } from './schema'
import type { TopicIssue } from './topic-issue'

/** The issue that is ready before its week has started. Monday's run puts it in the new week's draft. */

const NEXT = 'newsletter_next'

export interface Next {
  issue: TopicIssue
  take?: string
  takeHeading?: string
  by?: TakeAuthor
}

async function raw(): Promise<string | undefined> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, [NEXT]))
  return row?.value
}

function parse(value: string | undefined): Next | null {
  try {
    return JSON.parse(value ?? 'null')
  } catch {
    return null
  }
}

export const readNext = async (): Promise<Next | null> => parse(await raw())

export async function saveNext(next: Next): Promise<void> {
  const value = JSON.stringify(next)
  await db.insert(settings).values({ key: NEXT, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/** Only when none is waiting. False when one is, which stays as it was. */
export async function addNext(next: Next): Promise<boolean> {
  const added = await db.insert(settings).values({ key: NEXT, value: JSON.stringify(next) }).onConflictDoNothing().returning({ key: settings.key })
  return added.length > 0
}

export async function dropNext(): Promise<void> {
  await db.delete(settings).where(eq(settings.key, NEXT))
}

/** Changes it only from the state it was read in, so nothing saved meanwhile is lost, and one that Monday took isn't brought back. Null when `change` says no, or it is gone. */
export async function changeNext(change: (before: Next) => Next | null): Promise<Next | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const value = await raw()
    const before = parse(value)
    const after = before && change(before)
    if (!after) return null
    const saved = await db
      .update(settings)
      .set({ value: JSON.stringify(after), updatedAt: new Date() })
      .where(and(eq(settings.key, NEXT), eq(settings.value, value!)))
      .returning({ key: settings.key })
    if (saved.length > 0) return after
  }
  throw new Error('The next issue kept changing while it was saved')
}
