import { and, desc, sql } from 'drizzle-orm'
import { allArticles, leadArticle } from './article-store'
import { db } from './db'
import { allSavedIssues } from './page-store'
import { syntheses } from './schema'

const series = sql<string | null>`${syntheses.overview} #>> '{newsletter,issue,series}'`

/** Which series readers had, newest first: of the articles that were published or sent, or that lead the next newsletter. Then those of issues from when each belonged to a synthesis. */
export async function pastSeries(): Promise<string[]> {
  const [articles, saved, lead, rows] = await Promise.all([
    allArticles(),
    allSavedIssues(),
    leadArticle(),
    db
      .select({ series })
      .from(syntheses)
      .where(and(sql`${series} is not null`, sql`${syntheses.overview} #>> '{newsletter,format}' = 'topic'`))
      .orderBy(desc(syntheses.createdAt))
      .limit(20),
  ])
  const used = articles.flatMap(({ id, issue, sentAt, goesAt, approvedAt }) => {
    const at = sentAt ?? goesAt ?? approvedAt ?? saved.get(id)?.page?.at ?? (id === lead?.id ? new Date().toISOString() : undefined)
    return issue?.series && at ? [{ series: issue.series, at }] : []
  })
  return [...used.sort((a, b) => b.at.localeCompare(a.at)).map((u) => u.series), ...rows.flatMap((r) => r.series ?? [])]
}
