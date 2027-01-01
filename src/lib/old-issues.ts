import { createHash } from 'node:crypto'
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { addArticle, allArticles, changeArticle, getArticle, leadArticle, saveLead, type Article } from './article-store'
import { db } from './db'
import { copyEdit, dropEdit } from './last-edit'
import { forgetDraft, waitingWeek } from './newsletter'
import { dropIssue, getSavedIssue, readSetting, saveIssue, type SavedIssue } from './page-store'
import { settings, syntheses } from './schema'
import type { TopicIssue } from './topic-issue'

/**
 * Until January 2027 an article was kept in one of three places: with a week's
 * synthesis, in wait for the next one, or beside them to choose from. This
 * gives each that nobody has sent a place of its own, once. Those that went out
 * stay where they are, and can still be read.
 */

const DONE = 'articles_moved'
const NEXT = 'newsletter_next'
const KEPT = 'kept_issue_'

type Old = { issue: TopicIssue } & Pick<SavedIssue, 'take' | 'takeHeading' | 'by'> & { id?: string; keptAt?: string; web?: SavedIssue }

/** The same id each time, so a second try can't make a second article */
const idFrom = (from: string) => createHash('sha256').update(from).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5')

/** What someone corrected on the web page before its email went out is part of the article now. Once nobody can change that, the page keeps its own words. */
function corrected(issue: TopicIssue, saved: SavedIssue): { issue: TopicIssue; saved: SavedIssue } | null {
  const { page, edited, ...rest } = saved
  const copy = page ?? edited
  if (!copy?.editedAt || !copy.topic) return null
  const { headline, intro, take, topic: { story, nearby, moment, links, signoff, takeHeading } } = copy
  return {
    issue: { ...issue, headline, intro, story, nearby, moment, links, signoff, savedAt: copy.editedAt },
    saved: { ...rest, take, takeHeading: take && takeHeading, by: take ? rest.by : undefined, ...(page ? { page: { ...page, editedAt: undefined } } : {}) },
  }
}

async function move(from: string, article: Pick<Article, 'id' | 'createdAt' | 'issue'> & Partial<Article>, saved: SavedIssue): Promise<void> {
  // From a try that stopped half way, and someone may have changed it since
  if (await getArticle(article.id)) return
  const { issue, saved: own } = (article.issue && corrected(article.issue, saved)) ?? { issue: article.issue, saved }
  // First what belongs to it, so it never shows without
  await saveIssue(article.id, own)
  await copyEdit(from, article.id)
  await addArticle({ ...article, issue })
}

/** What was waiting to go out still leads the next newsletter */
const lead = async (id: string) => void ((await leadArticle()) ?? (await saveLead(id)))

/** False when one is on its way, since someone can still cancel that and change it */
async function moveAll(): Promise<boolean> {
  for (const { id, issue, sentAt, approvedAt } of await allArticles()) {
    const own = issue && !sentAt && !approvedAt && corrected(issue, await getSavedIssue(id))
    if (own && (await changeArticle(id, (now) => (now.issue?.savedAt === issue.savedAt ? { ...now, issue: own.issue } : null)))) await saveIssue(id, own.saved)
  }

  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings).where(or(inArray(settings.key, [NEXT]), sql`left(${settings.key}, ${KEPT.length}) = ${KEPT}`))
  // The one that waits for its week comes first, since it is the one to lead
  for (const { key, value } of rows.sort((a, b) => Number(b.key === NEXT) - Number(a.key === NEXT))) {
    const { issue, take, takeHeading, by, keptAt, web, ...old } = JSON.parse(value) as Old
    const next = key === NEXT
    const id = next ? idFrom(`${NEXT}:${issue.writtenAt}`) : old.id!
    await move(next ? 'next' : id, { id, createdAt: keptAt ?? issue.writtenAt, issue }, { ...web, ...(take ? { take, takeHeading, by } : {}) })
    if (next) {
      await lead(id)
      await dropEdit('next')
    }
    await db.delete(settings).where(and(eq(settings.key, key), eq(settings.value, value)))
  }

  const [run] = await db
    .select()
    .from(syntheses)
    .where(and(sql`${syntheses.overview} #>> '{newsletter,format}' = 'topic'`, sql`${syntheses.overview} #> '{newsletter,issue}' is not null`))
    .orderBy(desc(syntheses.createdAt))
    .limit(1)
  const issue = run?.overview?.newsletter?.issue
  const waiting = issue && (await waitingWeek(run.id))
  if (!waiting) return true
  if (waiting === 'going') return false
  const id = idFrom(run.id)
  await move(run.id, { id, createdAt: issue.writtenAt, issue, ...waiting }, await getSavedIssue(run.id))
  await lead(id)
  await forgetDraft(run.id)
  await dropIssue(run.id)
  await dropEdit(run.id)
  // Last, since a second try finds it by this. Its survey stays, for anyone who wants that instead.
  await db.update(syntheses).set({ overview: sql`${syntheses.overview} #- '{newsletter,issue}'` }).where(eq(syntheses.id, run.id))
  return true
}

/** Called before anything shows or adds to the articles. Tries again the next time when something went wrong. */
export async function moveOldIssues(): Promise<void> {
  try {
    if (await readSetting(DONE)) return
    if (!(await moveAll())) return
    await db.insert(settings).values({ key: DONE, value: new Date().toISOString() }).onConflictDoNothing()
  } catch (error) {
    console.error('[article] older issues not moved yet:', error instanceof Error ? error.message : error)
  }
}
