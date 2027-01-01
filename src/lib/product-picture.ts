import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db } from './db'
import { isGif } from './gif'
import { settings } from './schema'

/** Pictures of the product, for the newsletter. Named after their content, and kept, so emails that have gone out still show them. */

const keyFor = (id: string) => `product_picture:${id}`
export const PICTURE_ID = /^[0-9a-f]{32}$/
export const PICTURE_MAX_BYTES = 1_000_000

/** By the file's own first bytes, whatever it says it is. Mail apps show all of these. */
function typeOf(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (isGif(bytes)) return 'image/gif'
  return null
}

/** Its id, or null when it isn't a PNG, JPEG or GIF */
export async function savePicture(bytes: Buffer): Promise<string | null> {
  if (!typeOf(bytes)) return null
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32)
  await db.insert(settings).values({ key: keyFor(id), value: bytes.toString('base64') }).onConflictDoNothing()
  return id
}

export async function readPicture(id: string): Promise<{ type: string; bytes: Buffer } | null> {
  if (!PICTURE_ID.test(id)) return null
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, keyFor(id)))
  const bytes = Buffer.from(row?.value ?? '', 'base64')
  const type = typeOf(bytes)
  return type ? { type, bytes } : null
}
