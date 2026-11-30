const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A signal's evidence ids that can be looked up. Evidence is whatever ids the
 * synthesis model returned, and one malformed id makes a uuid query throw.
 * Mirrors validEvidenceIds in the app's src/lib/accounts.ts.
 */
export function validEvidenceIds(evidence: unknown): string[] {
  if (!Array.isArray(evidence)) return []
  return [...new Set(evidence.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))]
}
