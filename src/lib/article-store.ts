import { and, eq, sql } from 'drizzle-orm'
import { db } from './db'
import type { Newsletter } from './overview'
import { allSavedIssues } from './page-store'
import { settings } from './schema'
import { needsTopic, type TopicIssue } from './topic-issue'

/**
 * The articles that people write, or have Distill write. Each has a setting of
 * its own, away from the syntheses, so the weekly run never touches one. It can
 * be on the web page without ever being emailed. One at a time leads the next
 * newsletter. What is saved for any issue, such as the take and its web page,
 * is in lib/page-store.ts.
 */

/** Named after what was first kept this way */
const ARTICLE = 'extra_issue_'
const LEAD = 'newsletter_lead'

export interface Article {
  id: string
  /** What its email is called, in place of the newsletter's name */
  label?: string
  createdAt: string
  issue: TopicIssue | null
  /** The Monday after which Distill wrote it by itself, for people to choose from */
  round?: string
  /** Its draft in Resend, once it leads a newsletter */
  broadcastId?: string
  /** What that draft was made from */
  version?: string
  /** The page its email leads to, when it doesn't hold the whole article */
  address?: string | null
  /** Someone sent or scheduled it, here or in Resend */
  approvedAt?: string
  /** The time it was scheduled for */
  goesAt?: string
  /** Resend said that it went out */
  sentAt?: string
}

/** Resend no longer has one that was approved here. It may have been sent, and nobody should get it twice, unless its time hasn't come yet. */
export const mayBeSent = ({ approvedAt, goesAt }: Article) => Boolean(approvedAt) && !(goesAt && Date.parse(goesAt) > Date.now())

/** It has a headline and a story, so readers can have it */
export const isWritten = (issue: TopicIssue | null | undefined): issue is TopicIssue => Boolean(issue?.headline && issue.story)

function parse(value: string): Article | null {
  try {
    return JSON.parse(value)
  } catch {
    console.error('[article] a saved article is not JSON')
    return null
  }
}

async function raw(key: string): Promise<string | undefined> {
  const [row] = await db.select({ key: settings.key, value: settings.value }).from(settings).where(eq(settings.key, key))
  return row?.value
}

export async function getArticle(id: string): Promise<Article | null> {
  const value = await raw(ARTICLE + id)
  return value === undefined ? null : parse(value)
}

/** Newest first */
export async function allArticles(): Promise<Article[]> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(sql`left(${settings.key}, ${ARTICLE.length}) = ${ARTICLE}`)
  return rows.flatMap((r) => parse(r.value) ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Answers with its id. One that is there already under the same id stays as it is. */
export async function addArticle(made: Pick<Article, 'issue'> & Partial<Article>): Promise<string> {
  const article: Article = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...made }
  await db.insert(settings).values({ key: ARTICLE + article.id, value: JSON.stringify(article) }).onConflictDoNothing().returning({ key: settings.key })
  return article.id
}

/** Changes an article only from the state it was read in, so nothing saved meanwhile is lost. Null when `change` says no, or it is gone. */
export async function changeArticle(id: string, change: (before: Article) => Article | null): Promise<Article | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const value = await raw(ARTICLE + id)
    const before = value === undefined ? null : parse(value)
    const after = before && change(before)
    if (!after) return null
    const saved = await db
      .update(settings)
      .set({ value: JSON.stringify(after), updatedAt: new Date() })
      .where(and(eq(settings.key, ARTICLE + id), eq(settings.value, value!)))
      .returning({ key: settings.key })
    if (saved.length > 0) return after
  }
  throw new Error('An article kept changing while it was saved')
}

export async function dropArticle(id: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, ARTICLE + id))
}

/** The article that leads the newsletter someone is working on, or the last one that went out. Null for a survey of the news, or when nobody has chosen. */
export async function leadArticle(): Promise<Article | null> {
  const id = await raw(LEAD)
  return id ? getArticle(id) : null
}

export async function saveLead(id: string): Promise<void> {
  await db.insert(settings).values({ key: LEAD, value: id }).onConflictDoUpdate({ target: settings.key, set: { value: id, updatedAt: new Date() } })
}

export async function dropLead(): Promise<void> {
  await db.delete(settings).where(eq(settings.key, LEAD))
}

/** The article that stands for the newsletter now: the one that leads it, or the newest that was published when none does. Null when the news itself does, as a survey. newest: the newsletter of the last synthesis. */
export async function currentArticle(newest: Pick<Newsletter, 'format' | 'issue'> | null | undefined): Promise<(Article & { issue: TopicIssue }) | null> {
  const lead = await leadArticle()
  if (lead && isWritten(lead.issue)) return { ...lead, issue: lead.issue }
  if (newest && !needsTopic(newest)) return null
  const saved = await allSavedIssues()
  const at = (id: string) => saved.get(id)?.page?.at ?? ''
  const [last] = (await allArticles()).filter((a) => at(a.id)).sort((a, b) => at(b.id).localeCompare(at(a.id)))
  return last && isWritten(last.issue) ? { ...last, issue: last.issue } : null
}

/** In the shape that the email and the web page read */
export const asNewsletter = (issue: TopicIssue): Newsletter & { issue: TopicIssue } => ({ format: 'topic', issue, headline: issue.headline, intro: issue.intro, items: [], also: [] })
