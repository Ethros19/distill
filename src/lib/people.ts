import { asc, eq } from 'drizzle-orm'
import { authUsers, members } from './auth-schema'
import { db } from './db'
import { PICTURE_ID, savePicture } from './product-picture'

/** The people who can sign in, as readers of the newsletter may see them */

export interface Person {
  id: string
  /** Empty when Distill only knows their address */
  name: string
  email: string
  /** Their headshot's id, for /headshot/<id> */
  photo: string | null
}

/** Someone added without a name has their address as one, which isn't for readers */
const nameOf = (name: string) => (name.includes('@') ? '' : name.trim())
/** People can write to this column through the sign-in library, so only our own ids count */
export const photoOf = (image: string | null | undefined) => (image && PICTURE_ID.test(image) ? image : null)

const COLUMNS = { id: authUsers.id, name: authUsers.name, email: authUsers.email, image: authUsers.image }
const person = ({ image, name, ...row }: { id: string; name: string; email: string; image: string | null }): Person => ({ ...row, name: nameOf(name), photo: photoOf(image) })

export async function listPeople(): Promise<Person[]> {
  const rows = await db.select(COLUMNS).from(members).innerJoin(authUsers, eq(authUsers.id, members.userId)).orderBy(asc(members.createdAt))
  return rows.map(person)
}

export async function getPerson(id: string): Promise<Person | null> {
  const [row] = await db.select(COLUMNS).from(members).innerJoin(authUsers, eq(authUsers.id, members.userId)).where(eq(authUsers.id, id)).limit(1)
  return row ? person(row) : null
}

export async function renamePerson(id: string, name: string): Promise<void> {
  await db.update(authUsers).set({ name, updatedAt: new Date() }).where(eq(authUsers.id, id))
}

/**
 * Takes a data: address, or null for no photo. Its id, or null when it isn't a picture.
 * An old photo is kept, because emails that have gone out still show it.
 */
export async function setHeadshot(id: string, photo: string | null): Promise<string | null> {
  const saved = photo && (await savePicture(Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')))
  if (photo && !saved) return null
  await db.update(authUsers).set({ image: saved || null, updatedAt: new Date() }).where(eq(authUsers.id, id))
  return saved || null
}

/** Who a take is from, as it was when it was saved */
export interface TakeAuthor {
  id: string
  name: string
  photo?: string
}

/** With their newest name and photo, or as they were if they have since been removed */
export async function authorNow(by: TakeAuthor): Promise<Omit<TakeAuthor, 'id'>> {
  const now = await getPerson(by.id)
  const photo = now ? now.photo : by.photo
  return { name: now?.name || by.name, ...(photo ? { photo } : {}) }
}
