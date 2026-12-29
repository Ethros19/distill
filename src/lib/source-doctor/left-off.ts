import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'

/** Feed ids someone has already decided about, so the doctor doesn't raise them again */
function feedList(key: string) {
  return {
    async get(): Promise<string[]> {
      const row = await db.query.settings.findFirst({ where: eq(settings.key, key) })
      try {
        const ids: unknown = JSON.parse(row?.value ?? '[]')
        return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
      } catch {
        return []
      }
    },
    async save(ids: string[]): Promise<void> {
      const value = JSON.stringify([...new Set(ids)])
      await db
        .insert(settings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
    },
  }
}

/** Working feeds someone chose to keep off */
export const { get: getLeftOff, save: saveLeftOff } = feedList('feeds_left_off')

/** Quiet feeds someone chose to keep following, until they publish again */
export const { get: getKeptQuiet, save: saveKeptQuiet } = feedList('feeds_kept_quiet')
