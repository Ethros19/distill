import { db } from '@/lib/db'
import { inputs, syntheses, signals, settings } from '@/lib/schema'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import type { SynthesisInput, LLMSignal, PriorSignal } from '@/lib/llm/types'
import { and, eq, gte, lt, ne, or, inArray, isNotNull, isNull, notInArray, desc } from 'drizzle-orm'
import type { LLMProvider } from '@/lib/llm/provider'
import { CONVERSATION_SOURCES, NEWS_SOURCES, WORK_SOURCES } from '@/lib/source-roles'
import { overviewToMarkdown, writeOverview, type Overview } from '@/lib/overview'
import { getWorkspaceProfile, publicAbout } from '@/lib/company-config'
import { checkDocuments, getDocuments } from '@/lib/existing-work'
import { matchRelatedWork } from '@/lib/related-work'
import { fitToRead } from '@/lib/reading-room'
import { getStreams } from '@/lib/stream-config'
import { getStrategy } from '@/lib/strategy-settings'
import { getPage } from '@/lib/page-store'
import { earlierNews } from '@/lib/earlier-news'
import { pointsPerIssue } from '@/lib/email-design'
import { allArticles } from '@/lib/article-store'
import { isIssueWeek, weeksCovered } from '@/lib/send-time'
import { inTurn } from '@/lib/series'
import { pastSeries } from '@/lib/series-store'
import { suggestTopics } from '@/lib/topic-writer'
import { getEmailDesign } from '@/lib/weekly-email'
import { getWordingRules } from '@/lib/wording-settings'
import { refreshSignalImpact } from '@/lib/account-impact'

// ---------------------------------------------------------------------------
// Period calculation
// ---------------------------------------------------------------------------

export function calculatePeriod(now?: Date): { periodStart: Date; periodEnd: Date } {
  const periodEnd = now ?? new Date()
  const periodStart = new Date(periodEnd.getTime() - 7 * 24 * 60 * 60 * 1000)
  return { periodStart, periodEnd }
}

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export type SynthesisResult =
  | { status: 'completed'; synthesisId: string; signalCount: number; inputCount: number }
  | { status: 'skipped'; reason: string; inputCount: 0 }

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

function toSynthesisInput(row: typeof inputs.$inferSelect): SynthesisInput {
  return {
    id: row.id,
    summary: row.summary ?? '',
    type: row.type ?? 'observation',
    themes: row.themes ?? [],
    urgency: row.urgency ?? 1,
    source: row.source,
    notes: row.notes ?? undefined,
    stream: row.stream ?? undefined,
  }
}

/**
 * Keep only citations of inputs the model was given, and count strength from
 * what is left. A signal with no real evidence is dropped.
 */
export function checkCitations(found: LLMSignal[], known: Set<string>): LLMSignal[] {
  return found.flatMap((signal) => {
    const evidence = [...new Set(signal.evidence)].filter((id) => known.has(id))
    if (evidence.length < new Set(signal.evidence).size) {
      console.warn(`[synthesis] dropped ${new Set(signal.evidence).size - evidence.length} citation(s) that match no input`)
    }
    return evidence.length > 0 ? [{ ...signal, evidence, strength: evidence.length }] : []
  })
}

/** News, newsletters and articles, most urgent first. All of it is read. */
export async function loadMarket(periodStart: Date, periodEnd: Date, maxReadChars?: number): Promise<SynthesisInput[]> {
  const widerRows = await db
    .select()
    .from(inputs)
    .where(
      and(
        gte(inputs.createdAt, periodStart),
        lt(inputs.createdAt, periodEnd),
        eq(inputs.status, 'processed'),
        notInArray(inputs.source, [...WORK_SOURCES, ...CONVERSATION_SOURCES]),
        or(eq(inputs.isFeedback, false), inArray(inputs.source, NEWS_SOURCES)),
        // Sales pitches and notifications sent to the company are not news
        or(isNull(inputs.type), ne(inputs.type, 'message'), ne(inputs.source, 'email')),
      ),
    )
    .orderBy(desc(inputs.urgency), desc(inputs.createdAt))
  return fitToRead(
    widerRows.map((row) => ({
      ...toSynthesisInput(row),
      contributor: row.contributor,
      content: NEWS_SOURCES.includes(row.source) ? undefined : row.rawContent,
    })),
    maxReadChars,
  )
}

/** Everything a run reads. Null when there is nothing. */
export async function loadSynthesisInputs(periodStart: Date, periodEnd: Date, maxReadChars?: number) {
  // Query processed inputs within the period
  const inputRows = await db
    .select()
    .from(inputs)
    .where(
      and(
        gte(inputs.createdAt, periodStart),
        lt(inputs.createdAt, periodEnd),
        eq(inputs.status, 'processed'),
        notInArray(inputs.source, WORK_SOURCES),
        // A conversation always counts, even when it was filed as "not feedback"
        or(
          and(eq(inputs.isFeedback, true), notInArray(inputs.source, NEWS_SOURCES)),
          inArray(inputs.source, CONVERSATION_SOURCES),
        ),
      ),
    )

  // Map DB rows to SynthesisInput format for LLM provider
  const inside: SynthesisInput[] = inputRows.map((row) => ({
    ...toSynthesisInput(row),
    content: CONVERSATION_SOURCES.includes(row.source) ? row.rawContent : undefined,
  }))

  // The wider picture
  const [streams, market] = await Promise.all([getStreams(), loadMarket(periodStart, periodEnd, maxReadChars)])

  // Nothing to read: no AI call
  if (inputRows.length === 0 && market.length === 0) return null

  // Query prior signals that have been triaged (not 'new') for cross-synthesis dedup
  const priorSignalRows = await db
    .select({
      statement: signals.statement,
      status: signals.status,
      themes: signals.themes,
      strength: signals.strength,
      notes: signals.notes,
    })
    .from(signals)
    .where(ne(signals.status, 'new'))

  const priorSignals: PriorSignal[] = priorSignalRows.map((row) => ({
    statement: row.statement,
    status: row.status,
    themes: row.themes ?? [],
    strength: row.strength,
    notes: row.notes ?? undefined,
  }))

  // Load product context for feature-aware synthesis
  const { companyName, productContext } = await getWorkspaceProfile()
  const about = [
    companyName,
    `Topics they follow:\n${streams.map((s) => `- ${s.label}${s.description ? `: ${s.description}` : ''}`).join('\n')}`,
  ].filter(Boolean).join('\n')

  return { inside, market, priorSignals, productContext, about, publicAbout: publicAbout(companyName, streams) }
}

type SynthesisInputs = NonNullable<Awaited<ReturnType<typeof loadSynthesisInputs>>>

/** Signals from inside the company: its calls and feedback */
export async function findSignals({ inside, priorSignals, productContext }: SynthesisInputs, provider: LLMProvider): Promise<LLMSignal[]> {
  if (inside.length === 0) return []
  const found = await provider.synthesize(inside, priorSignals, productContext)
  return checkCitations(found, new Set(inside.map((i) => i.id)))
}

export async function runSynthesis(options?: {
  trigger?: string
  now?: Date
}): Promise<SynthesisResult> {
  const { periodStart, periodEnd } = calculatePeriod(options?.now)
  const provider = await getLLMProviderAsync()

  const read = await loadSynthesisInputs(periodStart, periodEnd, provider.maxReadChars)
  if (!read) return { status: 'skipped', reason: 'no inputs in period', inputCount: 0 }
  const inputCount = read.inside.length + read.market.length

  // Both take minutes, so they run together. A failed overview does not lose the signals.
  const [llmSignals, overview] = await Promise.all([findSignals(read, provider), tryOverview(read, provider, periodEnd)])

  // Insert synthesis record
  const [synthesisRecord] = await db
    .insert(syntheses)
    .values({
      periodStart,
      periodEnd,
      inputCount,
      signalCount: llmSignals.length,
      trigger: options?.trigger ?? 'cron',
      overview,
      digestMarkdown: overview ? overviewToMarkdown(overview) : null,
      industryInputIds: read.market.map((i) => i.id),
    })
    .returning()

  // Insert signal records (batch)
  let ids: string[] = []
  if (llmSignals.length > 0) {
    const inserted = await db
      .insert(signals)
      .values(
        llmSignals.map((signal) => ({
          synthesisId: synthesisRecord.id,
          statement: signal.statement,
          reasoning: signal.reasoning,
          evidence: signal.evidence,
          suggestedAction: signal.suggested_action,
          themes: signal.themes,
          strength: signal.strength,
        })),
      )
      .returning({ id: signals.id })

    ids = (inserted ?? []).map((row) => row.id).filter(Boolean)

    // Weight the new signals by the accounts and ARR behind their evidence
    // (supplementary — failures do not break the run; ranking falls back to strength)
    try {
      if (ids.length > 0) await refreshSignalImpact(ids)
    } catch (err) {
      console.error('[synthesis] account weighting failed:', err instanceof Error ? err.message : err)
    }
  }

  await linkExistingWork(synthesisRecord.id, overview, ids, llmSignals, provider)

  return {
    status: 'completed',
    synthesisId: synthesisRecord.id,
    signalCount: llmSignals.length,
    inputCount,
  }
}

/** An answer that didn't come does not break the run */
const orNothing = (what: string) => (err: unknown) => {
  console.error(`[synthesis] ${what} failed:`, err instanceof Error ? err.message : err)
  return null
}

/**
 * Attach work already in hand to what was saved: Linear items, and the team's
 * own documents, which also change a next step that asked for one of them.
 */
async function linkExistingWork(synthesisId: string, overview: Overview | null, ids: string[], found: LLMSignal[], provider: LLMProvider) {
  // Rows come back in insert order, so ids line up with the signals
  const saved = ids.length === found.length ? found : []
  const stories = overview?.items ?? []
  const steps = [
    ...saved.map((s) => ({ about: s.statement, action: s.suggested_action })),
    ...stories.map((s) => ({ about: s.title, action: s.action })),
  ]
  const [matches, checked] = await Promise.all([
    saved.length > 0 ? matchRelatedWork(saved, provider).catch(orNothing('matching work')) : null,
    getDocuments().then((documents) => checkDocuments(steps, documents, provider)).catch(orNothing('checking documents')),
  ])
  try {
    await Promise.all(
      saved.map((_, i) => {
        const { documents = [], action } = checked?.[i] ?? {}
        const relatedWork = [...documents, ...(matches?.[i] ?? [])]
        if (relatedWork.length === 0) return null
        return db.update(signals).set({ relatedWork, ...(documents.length > 0 ? { suggestedAction: action } : {}) }).where(eq(signals.id, ids[i]))
      }),
    )
    const forStories = checked?.slice(saved.length) ?? []
    if (overview && forStories.some((s) => s.documents.length > 0)) {
      const next = { ...overview, items: stories.map((item, i) => (forStories[i].documents.length > 0 ? { ...item, ...forStories[i] } : item)) }
      await db.update(syntheses).set({ overview: next, digestMarkdown: overviewToMarkdown(next) }).where(eq(syntheses.id, synthesisId))
    }
  } catch (err) {
    orNothing('saving matched work')(err)
  }
}

async function tryOverview({ inside, market, productContext, about, publicAbout }: SynthesisInputs, provider: LLMProvider, now: Date): Promise<Overview | null> {
  try {
    const [strategy, wording, { covers }, { newsletter: set }] = await Promise.all([getStrategy(), getWordingRules(), getPage(), getEmailDesign()])
    const { format } = set
    // A week without an issue only has the overview for the team. The next issue tells its news.
    const due = isIssueWeek(now, set)
    const earlier = due ? await earlierNews(now, set) : undefined
    const recent = await db
      .select({ overview: syntheses.overview })
      .from(syntheses)
      .where(isNotNull(syntheses.overview))
      .orderBy(desc(syntheses.createdAt))
      .limit(3)
    const alreadyTold = recent.flatMap((row) => row.overview?.items.map((item) => item.title) ?? [])
    // What the last articles are about, so no suggestion is about the same
    const written = due ? (await allArticles().catch(orNothing('reading the last articles')))?.slice(0, 30).flatMap(({ issue }) => issue?.topic || []) : undefined
    const series = due && set.series.length > 0 ? inTurn(set.series, (await pastSeries().catch(orNothing('looking up earlier series'))) ?? []) : []
    const [overview, topics] = await Promise.all([
      writeOverview({ inside, market, about, publicAbout, productContext, alreadyTold, strategy, wording, covers, earlier }, provider),
      // Someone can still ask for suggestions on the Publish page
      due && format === 'topic' && market.length > 0 ? suggestTopics({ strategy, wording, covers, publicAbout }, provider, { turnedDown: written, weeks: weeksCovered(now, set), points: pointsPerIssue(set), series }).catch(orNothing('suggesting topics')) : null,
    ])
    return overview?.newsletter ? { ...overview, newsletter: { ...overview.newsletter, format, ...(topics ? { topics } : {}) } } : overview
  } catch (err) {
    console.error('[synthesis] overview failed:', err instanceof Error ? err.message : err)
    return null
  }
}
