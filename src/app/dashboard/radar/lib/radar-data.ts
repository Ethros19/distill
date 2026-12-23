import { createHash } from 'crypto'
import { eq, sql } from 'drizzle-orm'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { getStreams, deriveStreamMaps } from '@/lib/stream-config'
import { getWorkspaceProfile, type WorkspaceProfile } from '@/lib/company-config'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import type { LLMProvider } from '@/lib/llm/provider'
import { getWordingRules } from '@/lib/wording-settings'
import { trendDirection } from '../../streams/lib/stream-intelligence'
import type { TrendDirection } from '../../streams/lib/types'

export interface RadarArticle {
  id: string
  summary: string | null
  feedUrl: string | null
  urgency: number | null
  createdAt: Date
}

export interface StreamBrief {
  stream: string
  label: string
  trend: TrendDirection
  inputCount: number
  priorCount: number
  topThemes: string[]
  articles: RadarArticle[]
  synopsis: string
  companyImplication: string
}

interface StreamInsight {
  synopsis: string
  companyImplication: string
}

/**
 * The last AI brief for each stream, kept in the database: writing one takes seconds and costs
 * money, and a server's own memory is lost whenever it goes idle.
 */
const SAVED = 'radar_insights'
/** Older than this, a brief is rewritten before it is shown again */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

interface SavedInsight extends StreamInsight {
  /** What it was written from. A different value means it needs rewriting. */
  basis: string
  at: number
}

function readSaved(value: string | undefined): Record<string, SavedInsight> {
  try {
    return JSON.parse(value ?? '{}')
  } catch {
    console.error('[radar] saved briefs are not valid JSON, writing new ones')
    return {}
  }
}

async function save(insights: Record<string, SavedInsight>): Promise<void> {
  const value = JSON.stringify(insights)
  await db
    .insert(settings)
    .values({ key: SAVED, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/** AI synopsis and company implication for a stream, from one call. Null when it fails. */
async function generateStreamInsight(
  provider: LLMProvider,
  profile: WorkspaceProfile,
  wording: string,
  label: string,
  articles: RadarArticle[],
): Promise<StreamInsight | null> {
  const summaries = articles.map((a, i) => `${i + 1}. ${a.summary}`)
  const company = profile.companyName ?? 'the company'
  try {
    const text = await provider.generateText({
      quality: 'fast',
      system: `You are a business intelligence analyst. From article summaries in one intelligence stream, produce two outputs.

Respond with ONLY a JSON object in this exact format, no markdown:
{"synopsis": "2-3 sentence brief on the overall state of this area. Be specific about key developments.", "company_implication": "1-2 sentences on what this means for the company named below: how these developments affect its product strategy, competitive position, or market opportunity."}${wording}`,
      prompt: [
        `Company: ${company}`,
        profile.productContext && `About the company:\n${profile.productContext.slice(0, 2000)}`,
        `Stream: ${label}`,
        `Articles:\n${summaries.join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    })
    const cleaned = text.replace(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/, '$1').trim()
    const parsed = JSON.parse(cleaned)
    return parsed.synopsis ? { synopsis: parsed.synopsis, companyImplication: parsed.company_implication || '' } : null
  } catch (error) {
    console.error(`[radar] brief for ${label} failed:`, error instanceof Error ? error.message : error)
    return null
  }
}

/** What a stream says when there is no AI brief for it */
function plainSynopsis({ articles, topThemes: themes, trend, inputCount: count }: Pick<StreamBrief, 'articles' | 'topThemes' | 'trend' | 'inputCount'>): string {
  if (articles.length === 0) {
    return themes.length > 0
      ? `No articles yet. Tracked themes include ${themes.join(', ')}.`
      : 'No intelligence data available for this stream yet.'
  }
  const trendWord = trend === 'rising' ? 'Rising' : trend === 'falling' ? 'Declining' : 'Steady'
  const themeStr = themes.length > 0 ? ` Key themes: ${themes.slice(0, 3).join(', ')}.` : ''
  return `${trendWord} activity with ${count} items tracked.${themeStr} ${articles.length} articles available.`
}

/**
 * Fetch per-stream intelligence briefs: volume/trend, top themes, top 10 articles,
 * and the AI brief. A brief whose articles have changed is still shown, and rewritten
 * after the page is sent, so the page only waits for AI when a stream has none.
 */
export async function getRadarData(windowDays = 14): Promise<StreamBrief[]> {
  const now = Date.now()
  const halfWindow = Math.floor(windowDays / 2)
  const currentStart = new Date(now - halfWindow * 24 * 60 * 60 * 1000)
  const priorStart = new Date(now - windowDays * 24 * 60 * 60 * 1000)
  const since = priorStart

  const [volumeResult, themeResult, articleResult, streams, provider, profile, wording, [savedRow]] = await Promise.all([
    db.execute(sql`
      SELECT
        stream,
        sum(CASE WHEN created_at >= ${currentStart.toISOString()} THEN 1 ELSE 0 END)::int AS current_count,
        sum(CASE WHEN created_at < ${currentStart.toISOString()} THEN 1 ELSE 0 END)::int AS prior_count
      FROM inputs
      WHERE is_feedback = false
        AND created_at >= ${since.toISOString()}
        AND stream IS NOT NULL
      GROUP BY stream
    `),

    db.execute(sql`
      SELECT stream, theme, freq::int AS freq
      FROM (
        SELECT
          stream,
          lower(replace(jsonb_array_elements_text(themes), '_', ' ')) AS theme,
          count(*)::int AS freq,
          rank() OVER (PARTITION BY stream ORDER BY count(*) DESC) AS rn
        FROM inputs
        WHERE is_feedback = false
          AND themes IS NOT NULL
          AND jsonb_array_length(themes) > 0
          AND created_at >= ${since.toISOString()}
        GROUP BY stream, lower(replace(jsonb_array_elements_text(themes), '_', ' '))
      ) ranked
      WHERE rn <= 5
      ORDER BY stream, freq DESC
    `),

    db.execute(sql`
      SELECT id, stream, summary, feed_url, urgency, created_at
      FROM (
        SELECT
          id, stream, summary, feed_url, urgency, created_at,
          row_number() OVER (
            PARTITION BY stream
            ORDER BY urgency DESC NULLS LAST, created_at DESC
          ) AS rn
        FROM inputs
        WHERE is_feedback = false
          AND summary IS NOT NULL
          AND created_at >= ${since.toISOString()}
          AND stream IS NOT NULL
      ) ranked
      WHERE rn <= 10
      ORDER BY stream, rn
    `),
    getStreams(),
    // No AI configured yet: the radar still works, with plain summaries
    getLLMProviderAsync().catch(() => null),
    getWorkspaceProfile(),
    getWordingRules(),
    db.select({ value: settings.value }).from(settings).where(eq(settings.key, SAVED)),
  ])

  // Build lookup maps
  const volumeMap = new Map<string, { current: number; prior: number }>()
  for (const row of (volumeResult as unknown as { rows: Array<{ stream: string; current_count: number; prior_count: number }> }).rows) {
    if (row.stream) volumeMap.set(row.stream, { current: row.current_count, prior: row.prior_count })
  }

  const themeMap = new Map<string, string[]>()
  for (const row of (themeResult as unknown as { rows: Array<{ stream: string; theme: string; freq: number }> }).rows) {
    if (!row.stream) continue
    const arr = themeMap.get(row.stream) ?? []
    arr.push(row.theme)
    themeMap.set(row.stream, arr)
  }

  const articleMap = new Map<string, RadarArticle[]>()
  for (const row of (articleResult as unknown as { rows: Array<{ id: string; stream: string; summary: string | null; feed_url: string | null; urgency: number | null; created_at: string }> }).rows) {
    if (!row.stream) continue
    const arr = articleMap.get(row.stream) ?? []
    arr.push({
      id: row.id,
      summary: row.summary,
      feedUrl: row.feed_url,
      urgency: row.urgency,
      createdAt: new Date(row.created_at),
    })
    articleMap.set(row.stream, arr)
  }

  const { labels } = deriveStreamMaps(streams)

  // Build base briefs (without synopsis)
  const baseBriefs = streams.map((streamCfg) => {
    const stream = streamCfg.id
    const vol = volumeMap.get(stream)
    const current = vol?.current ?? 0
    const prior = vol?.prior ?? 0
    const total = current + prior

    return {
      stream,
      label: labels[stream],
      trend: (total < 5 ? 'stable' : trendDirection(current, prior)) as TrendDirection,
      inputCount: total,
      priorCount: prior,
      topThemes: themeMap.get(stream) ?? [],
      articles: articleMap.get(stream) ?? [],
    }
  })

  const saved = readSaved(savedRow?.value)
  const current: Record<string, SavedInsight> = {}
  const write = async (b: (typeof baseBriefs)[number], basis: string) => {
    const insight = provider && (await generateStreamInsight(provider, profile, wording, b.label, b.articles))
    if (insight) current[b.stream] = { ...insight, basis, at: Date.now() }
  }

  const later: (() => Promise<void>)[] = []
  let wrote = false
  await Promise.all(
    baseBriefs.map(async (b) => {
      if (b.articles.length === 0) return
      const basis = createHash('sha256')
        .update(JSON.stringify([profile, b.label, b.articles.map((a) => a.id).sort(), ...(wording ? [wording] : [])]))
        .digest('hex')
      const last = saved[b.stream]
      if (last && now - last.at < MAX_AGE_MS) {
        current[b.stream] = last
        if (last.basis !== basis && provider) later.push(() => write(b, basis))
        return
      }
      await write(b, basis)
      wrote ||= b.stream in current
    }),
  )

  const briefs = baseBriefs.map((b) => ({
    ...b,
    synopsis: current[b.stream]?.synopsis ?? plainSynopsis(b),
    companyImplication: current[b.stream]?.companyImplication ?? '',
  }))

  if (wrote || later.length > 0) {
    after(async () => {
      try {
        await Promise.all(later.map((run) => run()))
        await save(current)
      } catch (error) {
        console.error('[radar] saving briefs failed:', error)
      }
    })
  }
  return briefs
}
