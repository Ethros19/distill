import { eq, sql } from 'drizzle-orm'
import { db } from './db'
import { readPage, type PageSettings, type PublishedIssue } from './newsletter-page'
import type { TakeAuthor } from './people'
import { settings } from './schema'

/** Saved page settings, and what is saved for each issue. Kept apart from lib/issues.ts so the email can read them too. */

const PAGE = 'newsletter_page'
const PHOTO = 'newsletter_page_photo'
const ISSUE = 'issue_'
/** The email that is waiting, or the last one that went out */
export const DRAFT = 'newsletter_draft'

export interface SavedIssue {
  /** The author's own few sentences */
  take?: string
  /** Its heading, when it has one of its own */
  takeHeading?: string
  /** Who wrote it. Without this it is from the author named on the page. */
  by?: TakeAuthor
  page?: PublishedIssue
  /** Its corrected copy, kept while it is off the page */
  edited?: PublishedIssue
  /** Taken off the page by hand, so sending doesn't put it back */
  off?: boolean
  /** Its page was deleted, so it is no longer offered. Goes with off. */
  deleted?: boolean
  /** The address it had when it was taken off, so links to it work if it comes back */
  slug?: string
}

async function get(key: string): Promise<string | undefined> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key))
  return row?.value
}

export { get as readSetting }

async function put(key: string, value: string): Promise<void> {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

export const getPage = async (): Promise<PageSettings> => readPage(await get(PAGE))
export const savePage = (page: PageSettings): Promise<void> => put(PAGE, JSON.stringify(page))

/** The synthesis behind the current newsletter. Null before there is a draft. */
export async function draftRun(): Promise<string | null> {
  try {
    return JSON.parse((await get(DRAFT)) ?? 'null')?.synthesisId ?? null
  } catch {
    return null
  }
}

function parse(value: string | undefined): SavedIssue {
  try {
    return JSON.parse(value ?? '{}')
  } catch {
    console.error('[news] a saved issue is not JSON')
    return {}
  }
}

export const getSavedIssue = async (synthesisId: string): Promise<SavedIssue> => parse(await get(ISSUE + synthesisId))
export const saveIssue = (synthesisId: string, issue: SavedIssue): Promise<void> => put(ISSUE + synthesisId, JSON.stringify(issue))

/** Another article took its place, so the old one's address and corrections aren't its own. One that is on the page stays as it is. */
export async function forgetPage(id: string): Promise<void> {
  const { slug, edited, ...rest } = await getSavedIssue(id)
  if (!rest.page && (slug || edited)) await saveIssue(id, rest)
}

export async function dropIssue(id: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, ISSUE + id))
}

/** Everything saved about issues, by the id of their synthesis or extra issue */
export async function allSavedIssues(): Promise<Map<string, SavedIssue>> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(sql`left(${settings.key}, ${ISSUE.length}) = ${ISSUE}`)
  return new Map(rows.map((r) => [r.key.slice(ISSUE.length), parse(r.value)]))
}

const IMAGE = /^data:(image\/(?:png|jpeg));base64,[A-Za-z0-9+/]+=*$/
export const PHOTO_MAX = 400_000

export const isPhoto = (value: string) => value.length <= PHOTO_MAX && IMAGE.test(value)

export async function savePhoto(value: string | null): Promise<void> {
  if (value) await put(PHOTO, value)
  else await db.delete(settings).where(eq(settings.key, PHOTO))
}

export async function getPhoto(): Promise<{ type: string; bytes: Buffer } | null> {
  const value = await get(PHOTO)
  const type = value?.match(IMAGE)?.[1]
  return type ? { type, bytes: Buffer.from(value!.slice(value!.indexOf(',') + 1), 'base64') } : null
}

/** Its version, without loading it. Null when there is none. */
export async function photoVersion(): Promise<number | null> {
  const [row] = await db.select({ at: settings.updatedAt }).from(settings).where(eq(settings.key, PHOTO))
  return row?.at.getTime() ?? null
}
