import { and, desc, sql } from 'drizzle-orm'
import { db } from './db'
import { syntheses } from './schema'

const series = sql<string | null>`${syntheses.overview} #>> '{newsletter,issue,series}'`

/** Which series the regular issues belonged to, newest first. A week that went out as a survey doesn't count. */
export async function pastSeries(): Promise<string[]> {
  const rows = await db
    .select({ series })
    .from(syntheses)
    .where(and(sql`${series} is not null`, sql`${syntheses.overview} #>> '{newsletter,format}' = 'topic'`))
    .orderBy(desc(syntheses.createdAt))
    .limit(20)
  return rows.flatMap((r) => r.series ?? [])
}
