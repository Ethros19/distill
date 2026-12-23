import { asc, eq, inArray } from 'drizzle-orm'
import { db } from './db'
import { parseRecipients } from './integration-config'
import { digestSubscribers, settings, type DigestSubscriber } from './schema'

/**
 * Who gets the weekly Signals email. People who sign in and people who only get
 * the email are the same here: an address that is on the list. Newsletter
 * readers are not here: they are a list in Resend (see lib/newsletter.ts).
 */

const SIGNALS = inArray(digestSubscribers.edition, ['signals', 'both'])

const IMPORTED = 'digest_recipients_imported'

const normal = (email: string) => email.trim().toLowerCase()

/** Carry over the old comma-separated recipients (setting or DIGEST_RECIPIENTS), once. True when it changed the list. */
async function importOldRecipients(): Promise<boolean> {
  const rows = await db.select().from(settings).where(inArray(settings.key, [IMPORTED, 'digest_recipients']))
  if (rows.some((r) => r.key === IMPORTED)) return false
  const saved = rows.find((r) => r.key === 'digest_recipients')?.value.trim()
  const emails = [...new Set(parseRecipients(saved || process.env.DIGEST_RECIPIENTS).map(normal))]
  if (emails.length > 0) {
    await db.insert(digestSubscribers).values(emails.map((email) => ({ email, edition: 'signals' as const }))).onConflictDoNothing()
  }
  await db.insert(settings).values({ key: IMPORTED, value: 'true' }).onConflictDoNothing()
  return emails.length > 0
}

export async function listSubscribers(): Promise<DigestSubscriber[]> {
  const list = () => db.select().from(digestSubscribers).where(SIGNALS).orderBy(asc(digestSubscribers.createdAt))
  const [imported, listed] = await Promise.all([importOldRecipients(), list()])
  return imported ? list() : listed
}

/** Turn someone's Signals email on, adding them if they are new. Gives their id. */
export async function subscribe(email: string, name: string): Promise<string> {
  await importOldRecipients()
  const [row] = await db
    .insert(digestSubscribers)
    .values({ email: normal(email), name: name.trim() || null, edition: 'signals' })
    .onConflictDoUpdate({ target: digestSubscribers.email, set: { edition: 'signals', active: true } })
    .returning({ id: digestSubscribers.id })
  return row.id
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
