import { and, desc, eq, gte, isNotNull, lt } from 'drizzle-orm'
import { db } from './db'
import type { Overview } from './overview'
import { WEEK, mondayOf } from './quarter'
import { syntheses } from './schema'
import { weeksCovered, type Rhythm } from './send-time'

/** What the weekly run found in the week before, when that week had no issue of its own. Null when it had one. */
export async function earlierNews(at: Date, rhythm: Rhythm): Promise<Overview | null> {
  if (weeksCovered(at, rhythm) === 1) return null
  const monday = mondayOf(at)
  const [row] = await db
    .select({ overview: syntheses.overview })
    .from(syntheses)
    .where(and(eq(syntheses.trigger, 'cron'), isNotNull(syntheses.overview), gte(syntheses.periodEnd, new Date(monday.getTime() - WEEK)), lt(syntheses.periodEnd, monday)))
    .orderBy(desc(syntheses.createdAt))
    .limit(1)
  return row?.overview ?? null
}
