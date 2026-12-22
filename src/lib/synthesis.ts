import { db } from '@/lib/db'
import { inputs, syntheses, signals, settings } from '@/lib/schema'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import type { SynthesisInput, LLMSignal, PriorSignal } from '@/lib/llm/types'
import { and, eq, gte, lt, ne, or, inArray, notInArray, desc } from 'drizzle-orm'
import type { LLMProvider } from '@/lib/llm/provider'
import { CONVERSATION_SOURCES, WORK_SOURCES } from '@/lib/source-roles'
import { matchRelatedWork } from '@/lib/related-work'
import { getStreams } from '@/lib/stream-config'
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

/** Read the period and find its signals, without saving anything. Null when there is nothing to read. */
export async function findSignals(periodStart: Date, periodEnd: Date, provider: LLMProvider) {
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
        or(eq(inputs.isFeedback, true), inArray(inputs.source, CONVERSATION_SOURCES)),
      ),
    )

  // Nothing to read: no AI call
  if (inputRows.length === 0) return null

  // Map DB rows to SynthesisInput format for LLM provider
  const synthesisInputs: SynthesisInput[] = inputRows.map((row) => ({
    ...toSynthesisInput(row),
    content: CONVERSATION_SOURCES.includes(row.source) ? row.rawContent : undefined,
  }))

  // Query non-feedback industry inputs from all configured streams
  // High-volume streams get a lower query limit to avoid prompt bloat
  const streams = await getStreams()
  const highVolumeStreams = streams.filter((s) => s.highVolume).map((s) => s.id)
  const coreStreams = streams.filter((s) => s.id !== 'product' && !s.highVolume).map((s) => s.id)
  const queries = [
    db
      .select()
      .from(inputs)
      .where(
        and(
          gte(inputs.createdAt, periodStart),
          lt(inputs.createdAt, periodEnd),
          eq(inputs.status, 'processed'),
          eq(inputs.isFeedback, false),
          notInArray(inputs.source, [...WORK_SOURCES, ...CONVERSATION_SOURCES]),
          inArray(inputs.stream, coreStreams),
        ),
      )
      .orderBy(desc(inputs.urgency), desc(inputs.createdAt))
      .limit(50),
    ...highVolumeStreams.map((stream) =>
      db
        .select()
        .from(inputs)
        .where(
          and(
            gte(inputs.createdAt, periodStart),
            lt(inputs.createdAt, periodEnd),
            eq(inputs.status, 'processed'),
            eq(inputs.isFeedback, false),
            notInArray(inputs.source, [...WORK_SOURCES, ...CONVERSATION_SOURCES]),
            eq(inputs.stream, stream),
          ),
        )
        .orderBy(desc(inputs.urgency), desc(inputs.createdAt))
        .limit(20),
    ),
  ]
  const results = await Promise.all(queries)
  const industryRows = results.flat()

  const industryInputs: SynthesisInput[] = industryRows.map(toSynthesisInput)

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
  const [ctxRow] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, 'product_context'))
  const productContext = ctxRow?.value || undefined

  const found = await provider.synthesize(synthesisInputs, priorSignals, productContext, industryInputs)
  return {
    signals: checkCitations(found, new Set(inputRows.map((row) => row.id))),
    inputCount: inputRows.length,
    industryInputs,
    productContext,
  }
}

export async function runSynthesis(options?: {
  trigger?: string
  now?: Date
}): Promise<SynthesisResult> {
  const { periodStart, periodEnd } = calculatePeriod(options?.now)
  const provider = await getLLMProviderAsync()

  const found = await findSignals(periodStart, periodEnd, provider)
  if (!found) return { status: 'skipped', reason: 'no inputs in period', inputCount: 0 }
  const { signals: llmSignals, inputCount, industryInputs, productContext } = found

  // Insert synthesis record
  const [synthesisRecord] = await db
    .insert(syntheses)
    .values({
      periodStart,
      periodEnd,
      inputCount,
      signalCount: llmSignals.length,
      trigger: options?.trigger ?? 'cron',
      industryInputIds: industryInputs.map((i) => i.id),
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

  // Both are supplementary: a failure is logged and does not break the run
  await Promise.all([
    linkRelatedWork(ids, llmSignals, provider),
    writeNarrative(synthesisRecord.id, llmSignals, industryInputs, productContext, provider),
  ])

  return {
    status: 'completed',
    synthesisId: synthesisRecord.id,
    signalCount: llmSignals.length,
    inputCount,
  }
}

/** Attach work already in hand to the saved signals */
async function linkRelatedWork(ids: string[], found: LLMSignal[], provider: LLMProvider) {
  // Rows come back in insert order, so ids line up with the signals
  if (ids.length === 0 || ids.length !== found.length) return
  try {
    const matches = await matchRelatedWork(found, provider)
    await Promise.all(
      ids.map((id, i) =>
        matches[i]?.length ? db.update(signals).set({ relatedWork: matches[i] }).where(eq(signals.id, id)) : null,
      ),
    )
  } catch (err) {
    console.error('[synthesis] matching work failed:', err instanceof Error ? err.message : err)
  }
}

async function writeNarrative(
  synthesisId: string,
  found: LLMSignal[],
  industryInputs: SynthesisInput[],
  productContext: string | undefined,
  provider: LLMProvider,
) {
  try {
    const narrative = await provider.generateNarrative(found, industryInputs, productContext)
    await db.update(syntheses).set({ digestMarkdown: narrative }).where(eq(syntheses.id, synthesisId))
    console.log(`[synthesis] narrative generated: ${narrative.length} chars`)
  } catch (err) {
    console.error('[synthesis] narrative generation failed:', err instanceof Error ? err.message : err)
  }
}
