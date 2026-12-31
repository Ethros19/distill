import { eq, sql } from 'drizzle-orm'
import { db } from './db'
import { getPerson } from './people'
import { settings } from './schema'
import type { TopicIssue } from './topic-issue'

/**
 * Who changed an issue last, for the people who work on it. Kept apart from
 * the issue, so that it never reaches readers, and never makes a draft or the
 * web page look out of date.
 */

const EDIT = 'last_edit_'

interface Saved {
  at: string
  /** Missing when Distill did it */
  by?: { id: string; name: string }
}

export interface LastEdit {
  at: string
  /** Null when it isn't known, as for issues from before this was kept */
  by: 'distill' | { name: string } | null
}

const parse = (value: string): Saved | null => {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

const put = async (id: string, value: string): Promise<void> =>
  void (await db.insert(settings).values({ key: EDIT + id, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } }))

/** The change is saved by now, so a problem here mustn't look as if it wasn't */
async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    console.error('[last edit]', error instanceof Error ? error.message : error)
  }
}

/** id: may take looking up. userId: null when Distill wrote it */
export const markEdit = (id: string | (() => Promise<string>), userId: string | null): Promise<void> =>
  quietly(async () => {
    const person = userId ? await getPerson(userId) : null
    const saved: Saved = { at: new Date().toISOString(), ...(userId ? { by: { id: userId, name: person?.name || person?.email || 'Someone' } } : {}) }
    await put(typeof id === 'string' ? id : await id(), JSON.stringify(saved))
  })

export const dropEdit = (id: string): Promise<void> => quietly(async () => void (await db.delete(settings).where(eq(settings.key, EDIT + id))))

/** An issue that goes into another week takes this with it */
export const copyEdit = (from: string, to: string): Promise<void> =>
  quietly(async () => {
    const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, EDIT + from))
    if (row) await put(to, row.value)
  })

/** Every one that was kept, by the id of the issue */
export async function allEdits(): Promise<Map<string, Saved>> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(sql`left(${settings.key}, ${EDIT.length}) = ${EDIT}`)
  return new Map(rows.flatMap((r) => {
    const saved = parse(r.value)
    return saved ? [[r.key.slice(EDIT.length), saved] as const] : []
  }))
}

/** What the issue itself says about when it changed */
export interface Known {
  issue?: Pick<TopicIssue, 'by' | 'writtenAt' | 'savedAt'> | null
  /** When it was written, for one that isn't about one story */
  writtenAt: string
  /** When its copy on the web page was corrected */
  correctedAt?: string
}

/** saved: what was kept for it, if anything. An issue that changed after that was changed by someone who isn't known. */
export function lastEdit(saved: Saved | undefined, { issue, writtenAt, correctedAt }: Known): LastEdit {
  const changed = [correctedAt, issue && (issue.by === 'person' || issue.savedAt !== issue.writtenAt) ? issue.savedAt : undefined].flatMap((at) => at ?? []).sort().at(-1)
  const written = issue?.writtenAt ?? writtenAt
  if (saved && saved.at >= (changed ?? written)) return { at: saved.at, by: saved.by ? { name: saved.by.name } : 'distill' }
  return changed ? { at: changed, by: null } : { at: written, by: 'distill' }
}
