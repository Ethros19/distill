import { and, eq } from 'drizzle-orm'
import { db } from './db'
import { settings } from './schema'

/** Writing an article takes minutes, so what one is about is held meanwhile */

const WRITING = 'kept_writing'
/** Longer than a function can run, so one that was cut off doesn't hold up the next */
const WRITING_MS = 6 * 60 * 1000

async function writingNow(): Promise<{ value: string; topic: string; at: number } | null> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, WRITING))
  return row ? { ...JSON.parse(row.value), value: row.value } : null
}

/** The theme of the article that is being written at this moment, which nobody can see yet */
export async function beingWritten(): Promise<string | null> {
  const now = await writingNow()
  return now && Date.now() - now.at < WRITING_MS ? now.topic : null
}

/** Holds a theme while its article is written, so nobody else starts on the same. Answers with how to let go of it, or null when another is being written. */
export async function holdTopic(topic: string): Promise<(() => Promise<void>) | null> {
  const old = await writingNow()
  const drop = (value: string) => db.delete(settings).where(and(eq(settings.key, WRITING), eq(settings.value, value)))
  if (old && Date.now() - old.at >= WRITING_MS) await drop(old.value)
  const value = JSON.stringify({ topic, at: Date.now(), id: crypto.randomUUID() })
  const added = await db.insert(settings).values({ key: WRITING, value }).onConflictDoNothing().returning({ key: settings.key })
  return added.length > 0 ? async () => void (await drop(value)) : null
}
