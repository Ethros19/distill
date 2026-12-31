import { and, eq, sql } from 'drizzle-orm'
import { db } from './db'
import type { Next } from './next-store'
import type { SavedIssue } from './page-store'
import { settings } from './schema'

/**
 * Whole issues to choose from, which nobody has picked yet. Each has a setting
 * of its own, so writing one never touches another. The one that was picked is
 * in the week, or waits for it in lib/next-store.ts.
 */

const KEPT = 'kept_issue_'

export interface Kept extends Next {
  id: string
  keptAt: string
  /** What was decided about its web page before it was swapped out */
  web?: Pick<SavedIssue, 'edited' | 'off' | 'deleted' | 'slug'>
}

function parse(value: string): Kept | null {
  try {
    return JSON.parse(value)
  } catch {
    console.error('[kept issue] a saved issue is not JSON')
    return null
  }
}

/** The one that was written first comes first, so none moves while others arrive */
export async function allKept(): Promise<Kept[]> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(sql`left(${settings.key}, ${KEPT.length}) = ${KEPT}`)
  return rows.flatMap((r) => parse(r.value) ?? []).sort((a, b) => a.issue.writtenAt.localeCompare(b.issue.writtenAt) || a.id.localeCompare(b.id))
}

export async function getKept(id: string): Promise<Kept | null> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, KEPT + id))
  return row ? parse(row.value) : null
}

export async function addKept(next: Next & Pick<Kept, 'web'>): Promise<string> {
  const id = crypto.randomUUID()
  const kept: Kept = { ...next, id, keptAt: new Date().toISOString() }
  await db.insert(settings).values({ key: KEPT + id, value: JSON.stringify(kept) })
  return id
}

export async function dropKept(id: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, KEPT + id))
}

const WRITING = 'kept_writing'
/** Longer than a function can run, so one that was cut off doesn't hold up the next */
const WRITING_MS = 6 * 60 * 1000

async function writingNow(): Promise<{ value: string; topic: string; at: number } | null> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, WRITING))
  return row ? { ...JSON.parse(row.value), value: row.value } : null
}

/** The theme of the issue that is being written at this moment, which nobody can see yet */
export async function beingWritten(): Promise<string | null> {
  const now = await writingNow()
  return now && Date.now() - now.at < WRITING_MS ? now.topic : null
}

/** Holds a theme while its issue is written, so nobody else starts on the same. Answers with how to let go of it, or null when another is being written. */
export async function holdTopic(topic: string): Promise<(() => Promise<void>) | null> {
  const old = await writingNow()
  const drop = (value: string) => db.delete(settings).where(and(eq(settings.key, WRITING), eq(settings.value, value)))
  if (old && Date.now() - old.at >= WRITING_MS) await drop(old.value)
  const value = JSON.stringify({ topic, at: Date.now(), id: crypto.randomUUID() })
  const added = await db.insert(settings).values({ key: WRITING, value }).onConflictDoNothing().returning({ key: settings.key })
  return added.length > 0 ? async () => void (await drop(value)) : null
}
