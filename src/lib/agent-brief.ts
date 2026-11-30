// ---------------------------------------------------------------------------
// Agent handoff — loads what a brief needs for one signal, drafts the agent
// spec with the configured LLM, and renders the brief for copy/paste, Linear
// and the MCP server. Rendering itself lives in agent-brief-render.ts.
// ---------------------------------------------------------------------------

import { eq, inArray } from 'drizzle-orm'
import { db } from './db'
import { inputs, settings, signals } from './schema'
import { getSignalAccounts } from './account-impact'
import { revenueCurrency, validEvidenceIds } from './accounts'
import { getLLMProviderAsync } from './llm/provider-factory'
import { MAX_SCOPE_EVIDENCE, SCOPE_EXCERPT_LENGTH } from './llm/agent-brief-prompt'
import type { ScopeEvidence, ScopeSignalInput } from './llm/types'
import {
  renderAgentBrief,
  renderAgentPrompt,
  type AgentSpec,
  type BriefAccount,
  type BriefEvidence,
  type BriefSignal,
} from './agent-brief-render'

type SignalRow = typeof signals.$inferSelect

export interface BriefContext {
  signal: BriefSignal
  accounts: BriefAccount[]
  evidence: BriefEvidence[]
  scopeEvidence: ScopeEvidence[]
}

export interface AgentBriefPayload {
  /** Markdown brief for a coding agent */
  brief: string
  /** Ready-to-paste Claude Code prompt wrapping the brief */
  prompt: string
  spec: AgentSpec | null
  generatedAt: string | null
  /** False when the brief is the fallback built from the signal alone */
  drafted: boolean
}

/** Short excerpt of raw feedback: whitespace collapsed, cut at a word boundary. */
export function excerptOf(raw: string, max = SCOPE_EXCERPT_LENGTH): string {
  const flat = raw.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()
}

export function appUrl(): string | undefined {
  const url = process.env.NEXT_PUBLIC_APP_URL?.trim()
  return url && /^https?:\/\//i.test(url) ? url : undefined
}

/** Load the signal's accounts and evidence. Account figures are read live, not from the stored totals. */
export async function loadBriefContext(signal: SignalRow): Promise<BriefContext> {
  const evidenceIds = validEvidenceIds(signal.evidence)
  const [impact, rows] = await Promise.all([
    getSignalAccounts(signal),
    evidenceIds.length > 0
      ? db
          .select({
            id: inputs.id,
            type: inputs.type,
            source: inputs.source,
            stream: inputs.stream,
            summary: inputs.summary,
            rawContent: inputs.rawContent,
          })
          .from(inputs)
          .where(inArray(inputs.id, evidenceIds))
      : Promise.resolve([]),
  ])

  // Keep the signal's evidence order; skip inputs that were deleted since
  const byId = new Map(rows.map((r) => [r.id, r]))
  const ordered = evidenceIds.map((id) => byId.get(id)).filter((r): r is (typeof rows)[number] => Boolean(r))

  const evidence: BriefEvidence[] = ordered.map((r) => ({
    id: r.id,
    type: r.type,
    source: r.source,
    accountName: impact.accountNameByInput.get(r.id) ?? null,
    summary: r.summary,
  }))

  // When a signal has more evidence than the model sees, send inputs from the
  // biggest accounts first so the brief reflects who matters most
  const arrByName = new Map(impact.accounts.map((a) => [a.name, a.arr ?? 0]))
  const rank = (r: (typeof ordered)[number]) => {
    const name = impact.accountNameByInput.get(r.id)
    return name === undefined ? -1 : (arrByName.get(name) ?? 0)
  }
  const forModel = ordered
    .map((r, index) => ({ r, index }))
    .sort((a, b) => rank(b.r) - rank(a.r) || a.index - b.index)
    .slice(0, MAX_SCOPE_EVIDENCE)
    .map(({ r }) => r)

  const scopeEvidence: ScopeEvidence[] = forModel.map((r) => ({
    id: r.id,
    type: r.type,
    source: r.source,
    stream: r.stream,
    summary: r.summary,
    excerpt: excerptOf(r.rawContent ?? ''),
    accountName: impact.accountNameByInput.get(r.id) ?? null,
  }))

  return {
    signal: {
      id: signal.id,
      statement: signal.statement,
      reasoning: signal.reasoning,
      suggestedAction: signal.suggestedAction,
      themes: signal.themes,
      strength: signal.strength,
      evidence: evidenceIds,
      accountCount: impact.accountCount,
      arrTotal: impact.arrTotal,
    },
    accounts: impact.accounts.map((a) => ({ name: a.name, arr: a.arr, tier: a.tier, inputCount: a.inputCount })),
    evidence,
    scopeEvidence,
  }
}

export function renderBriefPayload(
  ctx: BriefContext,
  spec: AgentSpec | null,
  generatedAt: Date | null,
): AgentBriefPayload {
  const brief = renderAgentBrief(ctx.signal, spec, ctx.accounts, ctx.evidence, {
    currency: revenueCurrency(),
    appUrl: appUrl(),
  })
  return {
    brief,
    prompt: renderAgentPrompt(brief),
    spec,
    generatedAt: generatedAt ? generatedAt.toISOString() : null,
    drafted: spec !== null,
  }
}

/** Linear issue description: the brief with agent-only sections folded away. */
export function renderLinearBrief(ctx: BriefContext, spec: AgentSpec): string {
  return renderAgentBrief(ctx.signal, spec, ctx.accounts, ctx.evidence, {
    currency: revenueCurrency(),
    appUrl: appUrl(),
    format: 'linear',
  })
    // The issue title already carries the brief's H1
    .replace(/^# .*\n+/, '')
}

async function loadProductContext(): Promise<string | undefined> {
  const [row] = await db.select().from(settings).where(eq(settings.key, 'product_context'))
  return row?.value?.trim() || undefined
}

/**
 * Draft (or redraft) the agent spec for a signal with the configured LLM and
 * store it. Throws LLM errors to the caller.
 */
export async function draftAgentSpec(signal: SignalRow): Promise<AgentBriefPayload> {
  const [ctx, productContext, provider] = await Promise.all([
    loadBriefContext(signal),
    loadProductContext(),
    getLLMProviderAsync(),
  ])

  const scopeInput: ScopeSignalInput = {
    statement: signal.statement,
    reasoning: signal.reasoning,
    suggestedAction: signal.suggestedAction,
    themes: signal.themes ?? [],
    strength: signal.strength,
    accountCount: ctx.signal.accountCount,
    arrTotal: ctx.signal.arrTotal,
    currency: revenueCurrency(),
    accounts: ctx.accounts.map((a) => ({ name: a.name, arr: a.arr, tier: a.tier })),
    evidence: ctx.scopeEvidence,
    totalEvidence: ctx.evidence.length,
    productContext,
  }

  const spec = await provider.scopeSignal(scopeInput)
  const generatedAt = new Date()
  await db.update(signals).set({ agentSpec: spec, agentSpecGeneratedAt: generatedAt }).where(eq(signals.id, signal.id))
  return renderBriefPayload(ctx, spec, generatedAt)
}
