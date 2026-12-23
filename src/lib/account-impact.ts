// ---------------------------------------------------------------------------
// Account impact — database side of account and revenue weighting.
//
//  - resolveAccountLink(): find the account for a new input at intake
//  - relinkInputsToAccounts(): re-run automatic matching after accounts change
//  - refreshSignalImpact(): recompute accountCount / arrTotal / impactScore
//  - getSignalAccounts(): accounts behind one signal, for detail views
//
// Pure matching and scoring logic lives in lib/accounts.ts.
// ---------------------------------------------------------------------------

import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { db } from './db'
import { accounts, inputs, signals } from './schema'
import type { AccountMatchSource } from './schema'
import {
  accountNameKey,
  matchAccount,
  summarizeSignalImpact,
  validEvidenceIds,
  type AccountLike,
  type SignalAccountSummary,
  type SignalImpact,
} from './accounts'

async function loadAccounts(): Promise<AccountLike[]> {
  const rows = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      domains: accounts.domains,
      arr: accounts.arr,
      tier: accounts.tier,
    })
    .from(accounts)
  return rows.map((r) => ({ ...r, domains: r.domains ?? [] }))
}

/**
 * Account link for a new input, ready to spread into an insert.
 * Never throws: intake must not fail because account lookup did.
 */
export async function resolveAccountLink(
  contributor: string,
): Promise<{ accountId?: string; accountMatchedBy?: AccountMatchSource }> {
  try {
    const all = await loadAccounts()
    const match = matchAccount(contributor, all)
    return match ? { accountId: match.accountId, accountMatchedBy: match.matchedBy } : {}
  } catch (error) {
    console.error('[accounts] account lookup failed during intake:', error instanceof Error ? error.message : error)
    return {}
  }
}

/**
 * Re-run automatic matching for every input not linked by hand. Inputs whose
 * match changed are updated in batches (one UPDATE per target account).
 * Returns the number of inputs whose link changed.
 */
/** Input source written by the RSS feed poller */
const FEED_SOURCE = 'rss'

export async function relinkInputsToAccounts(): Promise<number> {
  const all = await loadAccounts()

  const candidates = await db
    .select({
      id: inputs.id,
      source: inputs.source,
      contributor: inputs.contributor,
      accountId: inputs.accountId,
      accountMatchedBy: inputs.accountMatchedBy,
    })
    .from(inputs)
    .where(
      and(
        or(isNull(inputs.accountMatchedBy), ne(inputs.accountMatchedBy, 'manual')),
        // Feed items only matter here if they were linked before; most inputs are feed items
        or(ne(inputs.source, FEED_SOURCE), isNotNull(inputs.accountId)),
      ),
    )

  // Group changed inputs by their new link so each group is one UPDATE
  const groups = new Map<string, { accountId: string | null; matchedBy: AccountMatchSource | null; ids: string[] }>()
  for (const row of candidates) {
    // Feed items are third-party publications named after their feed, not
    // feedback from a customer, so they never link automatically
    const match = row.source === FEED_SOURCE ? null : matchAccount(row.contributor, all)
    const nextId = match?.accountId ?? null
    const nextBy = match?.matchedBy ?? null
    if (nextId === row.accountId && nextBy === (row.accountMatchedBy ?? null)) continue
    const key = `${nextId ?? 'none'}:${nextBy ?? 'none'}`
    const group = groups.get(key) ?? { accountId: nextId, matchedBy: nextBy, ids: [] }
    group.ids.push(row.id)
    groups.set(key, group)
  }

  let changed = 0
  for (const group of groups.values()) {
    // Chunk to keep parameter lists reasonable on large imports
    for (let i = 0; i < group.ids.length; i += 500) {
      const ids = group.ids.slice(i, i + 500)
      await db
        .update(inputs)
        .set({ accountId: group.accountId, accountMatchedBy: group.matchedBy })
        .where(inArray(inputs.id, ids))
      changed += ids.length
    }
  }
  return changed
}

/**
 * Recompute account count, ARR and impact score for signals. With no ids,
 * every signal is refreshed (used after account edits and imports). Only
 * signals whose values changed are written.
 */
export async function refreshSignalImpact(signalIds?: string[]): Promise<number> {
  if (signalIds && signalIds.length === 0) return 0

  const signalRows = await db
    .select({
      id: signals.id,
      evidence: signals.evidence,
      strength: signals.strength,
      accountCount: signals.accountCount,
      arrTotal: signals.arrTotal,
      impactScore: signals.impactScore,
    })
    .from(signals)
    .where(signalIds ? inArray(signals.id, signalIds) : undefined)

  if (signalRows.length === 0) return 0

  const evidenceIds = [...new Set(signalRows.flatMap((s) => validEvidenceIds(s.evidence)))]
  const inputAccount = new Map<string, string | null>()
  for (let i = 0; i < evidenceIds.length; i += 500) {
    const chunk = evidenceIds.slice(i, i + 500)
    const rows = await db
      .select({ id: inputs.id, accountId: inputs.accountId })
      .from(inputs)
      .where(inArray(inputs.id, chunk))
    for (const row of rows) inputAccount.set(row.id, row.accountId)
  }

  const accountsById = new Map((await loadAccounts()).map((a) => [a.id, a]))

  const changed: (Pick<SignalImpact, 'accountCount' | 'arrTotal' | 'impactScore'> & { id: string })[] = []
  for (const signal of signalRows) {
    const evidenceInputs = validEvidenceIds(signal.evidence).map((id) => ({
      accountId: inputAccount.get(id) ?? null,
    }))
    const impact = summarizeSignalImpact(signal.strength, evidenceInputs, accountsById)
    if (
      impact.accountCount === signal.accountCount &&
      impact.arrTotal === Number(signal.arrTotal) &&
      impact.impactScore === signal.impactScore
    ) {
      continue
    }
    const { accountCount, arrTotal, impactScore } = impact
    changed.push({ id: signal.id, accountCount, arrTotal, impactScore })
  }
  for (let i = 0; i < changed.length; i += 10) {
    await Promise.all(
      changed.slice(i, i + 10).map(({ id, ...values }) => db.update(signals).set(values).where(eq(signals.id, id))),
    )
  }
  return changed.length
}

/** Signals whose evidence includes the given input. */
export async function signalIdsForInput(inputId: string): Promise<string[]> {
  const rows = await db
    .select({ id: signals.id })
    .from(signals)
    .where(sql`${signals.evidence}::jsonb @> ${JSON.stringify([inputId])}::jsonb`)
  return rows.map((r) => r.id)
}

/**
 * Accounts behind a signal's evidence, plus per-input account names for
 * labelling evidence rows. Safe to call when no accounts exist.
 */
export async function getSignalAccounts(signal: {
  strength: number
  evidence: string[] | null
}): Promise<SignalImpact & { accountNameByInput: Map<string, string> }> {
  const evidenceIds = validEvidenceIds(signal.evidence)
  const empty = {
    ...summarizeSignalImpact(signal.strength, [], new Map()),
    accountNameByInput: new Map<string, string>(),
  }
  if (evidenceIds.length === 0) return empty

  const rows = await db
    .select({
      inputId: inputs.id,
      accountId: accounts.id,
      name: accounts.name,
      domains: accounts.domains,
      arr: accounts.arr,
      tier: accounts.tier,
    })
    .from(inputs)
    .innerJoin(accounts, eq(inputs.accountId, accounts.id))
    .where(and(inArray(inputs.id, evidenceIds)))

  if (rows.length === 0) return empty

  const accountsById = new Map<string, AccountLike>()
  const accountNameByInput = new Map<string, string>()
  for (const row of rows) {
    accountsById.set(row.accountId, {
      id: row.accountId,
      name: row.name,
      domains: row.domains ?? [],
      arr: row.arr,
      tier: row.tier,
    })
    accountNameByInput.set(row.inputId, row.name)
  }

  const impact = summarizeSignalImpact(
    signal.strength,
    rows.map((r) => ({ accountId: r.accountId })),
    accountsById,
  )
  return { ...impact, accountNameByInput }
}

/** Find the existing account that already owns a name or any of these domains. */
export async function findAccountConflict(
  name: string | undefined,
  domains: string[] | undefined,
  excludeId?: string,
): Promise<string | null> {
  const rows = await db.select({ id: accounts.id, name: accounts.name, domains: accounts.domains }).from(accounts)
  for (const row of rows) {
    if (row.id === excludeId) continue
    if (name && accountNameKey(row.name) === accountNameKey(name)) {
      return `An account named "${row.name}" already exists`
    }
    const taken = (domains ?? []).filter((d) => (row.domains ?? []).includes(d))
    if (taken.length > 0) {
      return `${taken.join(', ')} already belongs to ${row.name}`
    }
  }
  return null
}

/** Run both maintenance steps after accounts change. Errors are logged, not thrown. */
export async function syncAccountWeighting(): Promise<{ relinked: number; signalsUpdated: number }> {
  try {
    const relinked = await relinkInputsToAccounts()
    const signalsUpdated = await refreshSignalImpact()
    return { relinked, signalsUpdated }
  } catch (error) {
    console.error('[accounts] weighting refresh failed:', error instanceof Error ? error.message : error)
    return { relinked: 0, signalsUpdated: 0 }
  }
}

export type { SignalAccountSummary }
