import { eq } from 'drizzle-orm'
import { db } from './db'
import { settings } from './schema'
import { WordingSchema, wordingRules, type Wording } from './wording'

const KEY = 'preferred_wording'

export async function getWording(): Promise<Wording> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY))
  if (!row) return WordingSchema.parse({})
  try {
    return WordingSchema.parse(JSON.parse(row.value))
  } catch {
    console.error('[wording] the saved words are not valid, using none')
    return WordingSchema.parse({})
  }
}

/** Ready for a prompt. Empty when nothing is set. */
export const getWordingRules = async () => wordingRules(await getWording())

export async function saveWording(wording: Wording): Promise<void> {
  const value = JSON.stringify(wording)
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}
