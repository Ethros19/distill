import { asc, eq, inArray } from 'drizzle-orm'
import { db } from './db'
import { EDITIONS, type Edition, type Subscription } from './editions'
import { parseRecipients } from './integration-config'
import { digestSubscribers, settings, type DigestSubscriber } from './schema'

/**
 * Who gets the weekly email. People who sign in and people who only get the
 * email are the same here: an address that is on the list.
 */

const IMPORTED = 'digest_recipients_imported'

const normal = (email: string) => email.trim().toLowerCase()

/** Carry over the old comma-separated recipients (setting or DIGEST_RECIPIENTS), once, on the version they already get */
async function importOldRecipients(): Promise<void> {
  const rows = await db.select().from(settings).where(inArray(settings.key, [IMPORTED, 'digest_recipients']))
  if (rows.some((r) => r.key === IMPORTED)) return
  const saved = rows.find((r) => r.key === 'digest_recipients')?.value.trim()
  const emails = [...new Set(parseRecipients(saved || process.env.DIGEST_RECIPIENTS).map(normal))]
  if (emails.length > 0) {
    await db.insert(digestSubscribers).values(emails.map((email) => ({ email, edition: 'signals' as const }))).onConflictDoNothing()
  }
  await db.insert(settings).values({ key: IMPORTED, value: 'true' }).onConflictDoNothing()
}

export async function listSubscribers(): Promise<DigestSubscriber[]> {
  await importOldRecipients()
  return db.select().from(digestSubscribers).orderBy(asc(digestSubscribers.createdAt))
}

/** False when they were already on the list */
export async function addSubscriber(email: string, name: string, edition: Subscription): Promise<boolean> {
  await importOldRecipients()
  const added = await db
    .insert(digestSubscribers)
    .values({ email: normal(email), name: name.trim() || null, edition })
    .onConflictDoNothing()
    .returning({ id: digestSubscribers.id })
  return added.length > 0
}

/** Choose someone's version, and turn their email on */
export async function setEdition(email: string, name: string, edition: Subscription): Promise<void> {
  await importOldRecipients()
  await db
    .insert(digestSubscribers)
    .values({ email: normal(email), name: name.trim() || null, edition })
    .onConflictDoUpdate({ target: digestSubscribers.email, set: { edition, active: true } })
}

/** Turn it back on with the version they had. Someone new gets the newsletter: an admin gives out Signals. */
export async function resubscribe(email: string, name: string): Promise<void> {
  await importOldRecipients()
  await db
    .insert(digestSubscribers)
    .values({ email: normal(email), name: name.trim() || null })
    .onConflictDoUpdate({ target: digestSubscribers.email, set: { active: true } })
}

/** Stop one email, or everything when it is the only one they get or none is named */
export async function unsubscribeFrom(person: DigestSubscriber, edition: string | null): Promise<void> {
  const other = EDITIONS.find((e) => e !== edition)
  if (person.edition !== 'both' || !EDITIONS.includes(edition as Edition) || !other) return unsubscribe(person.email)
  await db.update(digestSubscribers).set({ edition: other }).where(eq(digestSubscribers.id, person.id))
}

export async function unsubscribe(email: string): Promise<void> {
  // Import first, or an old recipient who leaves now would come back with it
  await importOldRecipients()
  await db.update(digestSubscribers).set({ active: false }).where(eq(digestSubscribers.email, normal(email)))
}

export async function removeSubscriber(email: string): Promise<void> {
  await importOldRecipients()
  await db.delete(digestSubscribers).where(eq(digestSubscribers.email, normal(email)))
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The id is random and only appears in that person's own emails, so it stands in for signing in */
export async function findSubscriber(id: string): Promise<DigestSubscriber | null> {
  if (!UUID.test(id)) return null
  const [row] = await db.select().from(digestSubscribers).where(eq(digestSubscribers.id, id))
  return row ?? null
}
