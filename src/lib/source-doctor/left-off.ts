import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'

const KEY = 'feeds_left_off'

/** Working feeds someone chose to keep off, so the doctor doesn't suggest them again */
export async function getLeftOff(): Promise<string[]> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, KEY) })
  try {
    const ids: unknown = JSON.parse(row?.value ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

export async function saveLeftOff(ids: string[]): Promise<void> {
  const value = JSON.stringify([...new Set(ids)])
  await db
    .insert(settings)
    .values({ key: KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}
