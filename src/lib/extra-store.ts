import { and, eq, sql } from 'drizzle-orm'
import { db } from './db'
import type { Newsletter } from './overview'
import { settings } from './schema'
import type { TopicIssue } from './topic-issue'

/**
 * Issues that aren't a week's newsletter, such as a special on the quarter.
 * Each has a setting of its own, away from the syntheses, so the weekly run
 * never touches one, and one never takes a week's place. What is saved for any
 * issue, such as the take and its web page, is in lib/page-store.ts.
 */

const EXTRA = 'extra_issue_'

export interface ExtraIssue {
  id: string
  /** Its title, in place of the newsletter's name */
  label: string
  createdAt: string
  /** Null until it is started */
  issue: TopicIssue | null
  /** Its draft in Resend */
  broadcastId?: string
  /** What that draft was made from */
  version?: string
  /** The page its email leads to, when it doesn't hold the whole issue */
  address?: string | null
  /** Someone sent or scheduled it here */
  approvedAt?: string
  /** The time it was scheduled for */
  goesAt?: string
  /** Resend said that it went out */
  sentAt?: string
}

function parse(value: string): ExtraIssue | null {
  try {
    return JSON.parse(value)
  } catch {
    console.error('[extra issue] a saved issue is not JSON')
    return null
  }
}

async function raw(id: string): Promise<string | undefined> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, EXTRA + id))
  return row?.value
}

export async function getExtra(id: string): Promise<ExtraIssue | null> {
  const value = await raw(id)
  return value === undefined ? null : parse(value)
}

/** Newest first */
export async function allExtras(): Promise<ExtraIssue[]> {
  const rows = await db.select({ value: settings.value }).from(settings).where(sql`left(${settings.key}, ${EXTRA.length}) = ${EXTRA}`)
  return rows.flatMap((r) => parse(r.value) ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function addExtra(label: string): Promise<string> {
  const id = crypto.randomUUID()
  const extra: ExtraIssue = { id, label, createdAt: new Date().toISOString(), issue: null }
  await db.insert(settings).values({ key: EXTRA + id, value: JSON.stringify(extra) })
  return id
}

/** Changes an issue only from the state it was read in, so nothing saved meanwhile is lost. Null when `change` says no, or it is gone. */
export async function changeExtra(id: string, change: (before: ExtraIssue) => ExtraIssue | null): Promise<ExtraIssue | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const value = await raw(id)
    const before = value === undefined ? null : parse(value)
    const after = before && change(before)
    if (!after) return null
    const saved = await db
      .update(settings)
      .set({ value: JSON.stringify(after), updatedAt: new Date() })
      .where(and(eq(settings.key, EXTRA + id), eq(settings.value, value!)))
      .returning({ key: settings.key })
    if (saved.length > 0) return after
  }
  throw new Error('An extra issue kept changing while it was saved')
}

export async function dropExtra(id: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, EXTRA + id))
}

/** In the shape that the email and the web page read */
export const asNewsletter = (issue: TopicIssue): Newsletter & { issue: TopicIssue } => ({ format: 'topic', issue, headline: issue.headline, intro: issue.intro, items: [], also: [] })
