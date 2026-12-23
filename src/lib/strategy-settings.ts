import { eq } from 'drizzle-orm'
import { db } from './db'
import { settings } from './schema'

const KEY = 'communication_strategy'

/** Empty until someone writes one */
export async function getStrategy(): Promise<string> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY))
  return row?.value ?? ''
}

export async function saveStrategy(value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}
