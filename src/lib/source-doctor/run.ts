import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { checkEmail, checkFeeds, checkGranola, checkLinear, checkPipeline } from './checks'
import { applyFix } from './fixes'
import { offerReplacements } from './replacement'
import { SAFE_FIXES, redact, type DoctorReport, type Finding, type SourceType } from './types'

const REPORT_KEY = 'source_doctor_report'
/** LLM explanations per run, to keep cost bounded */
const MAX_EXPLANATIONS = 3

const CHECKS: { name: string; type: SourceType; run: (again: boolean) => Promise<Finding[]> }[] = [
  { name: 'Processing', type: 'pipeline', run: checkPipeline },
  { name: 'Granola', type: 'calls', run: checkGranola },
  { name: 'Email (Resend)', type: 'email', run: checkEmail },
  { name: 'Linear', type: 'work', run: checkLinear },
  { name: 'RSS feeds', type: 'feeds', run: async (again) => offerReplacements(await checkFeeds(), { again }) },
]

/** `again`: a person asked, so repeat searches that lately found nothing */
async function runChecks(checks = CHECKS, again = false): Promise<Finding[]> {
  const results = await Promise.allSettled(checks.map((c) => c.run(again)))
  return results.flatMap((r, i) => {
    if (r.status === 'fulfilled') return r.value
    // A check that crashed is itself a finding
    return [{
      id: `check:${checks[i].type}:crashed`,
      sourceType: checks[i].type,
      sourceName: checks[i].name,
      severity: 'error' as const,
      title: `The ${checks[i].name} check could not run`,
      unknownError: redact(r.reason instanceof Error ? r.reason.message : String(r.reason)),
    }]
  })
}

/** Ask the LLM to explain errors the checks couldn't classify. Never throws. */
async function explainUnknown(findings: Finding[]): Promise<void> {
  const unknown = findings.filter((f) => f.unknownError).slice(0, MAX_EXPLANATIONS)
  if (unknown.length === 0) return
  let provider
  try {
    provider = await getLLMProviderAsync()
  } catch {
    return
  }
  await Promise.all(
    unknown.map(async (f) => {
      try {
        f.explanation = await provider.explainError({
          source: f.sourceName,
          check: f.title,
          error: redact(f.unknownError!),
        })
      } catch (error) {
        console.error('[doctor] explanation failed:', error instanceof Error ? error.message : error)
      }
    }),
  )
}

const severityRank = { error: 0, warning: 1, info: 2, ok: 3 } as const

/**
 * Run every check. With autoFix (the daily run), apply fixes that only retry
 * work, then re-check so the report shows what is still wrong. Fixes that
 * change configuration are left for a person to click.
 */
export async function runDoctor({ trigger, autoFix }: { trigger: 'manual' | 'cron'; autoFix: boolean }): Promise<DoctorReport> {
  let findings = await runChecks(CHECKS, trigger === 'manual')

  if (autoFix) {
    const applied = new Map<string, { ok: boolean; message: string }>()
    const ran = new Set<string>()
    for (const f of findings) {
      if (!f.fix || !SAFE_FIXES.has(f.fix.action)) continue
      // Several findings can share one fix (e.g. one Granola sync)
      const key = `${f.fix.action}:${JSON.stringify(f.fix.params ?? {})}`
      if (!ran.has(key)) {
        ran.add(key)
        try {
          applied.set(key, await applyFix(f.fix.action, f.fix.params))
        } catch (error) {
          applied.set(key, { ok: false, message: redact(error instanceof Error ? error.message : String(error)) })
        }
      }
    }

    if (applied.size > 0) {
      const before = findings
      findings = await runChecks()
      const stillOpen = new Set(findings.map((f) => f.id))
      // Report fixed problems as resolved, and attach results to ones still open
      for (const f of before) {
        if (!f.fix || !SAFE_FIXES.has(f.fix.action)) continue
        const result = applied.get(`${f.fix.action}:${JSON.stringify(f.fix.params ?? {})}`)
        if (!result) continue
        if (stillOpen.has(f.id)) {
          const open = findings.find((x) => x.id === f.id)!
          open.resolved = { ok: result.ok, message: result.message, by: 'auto' }
        } else {
          findings.push({ ...f, severity: 'ok', fix: undefined, moreFixes: undefined, resolved: { ok: result.ok, message: result.message, by: 'auto' } })
        }
      }
    }
  }

  await explainUnknown(findings)
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity])

  const report: DoctorReport = { ranAt: new Date().toISOString(), trigger, findings }
  const value = JSON.stringify(report)
  await db
    .insert(settings)
    .values({ key: REPORT_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
  return report
}

export async function getLastReport(): Promise<DoctorReport | null> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, REPORT_KEY) })
  if (!row) return null
  try {
    return JSON.parse(row.value) as DoctorReport
  } catch {
    return null
  }
}

/** Drop a finding from the saved report once its fix worked, so the page stays current. */
export async function markFindingFixed(findingId: string, message: string): Promise<void> {
  const report = await getLastReport()
  if (!report) return
  const f = report.findings.find((x) => x.id === findingId)
  if (!f) return
  f.severity = 'ok'
  f.fix = undefined
  f.moreFixes = undefined
  f.resolved = { ok: true, message, by: 'manual' }
  const value = JSON.stringify(report)
  await db.update(settings).set({ value, updatedAt: new Date() }).where(eq(settings.key, REPORT_KEY))
}

/**
 * Check one kind of source again and put the result in the saved report, so the
 * page is right as soon as its settings change. Returns what is wrong now.
 */
export async function recheckSource(type: SourceType): Promise<Finding[]> {
  const findings = await runChecks(CHECKS.filter((c) => c.type === type))
  const report = await getLastReport()
  if (report) {
    report.findings = [...report.findings.filter((f) => f.sourceType !== type), ...findings].sort(
      (a, b) => severityRank[a.severity] - severityRank[b.severity],
    )
    await db
      .update(settings)
      .set({ value: JSON.stringify(report), updatedAt: new Date() })
      .where(eq(settings.key, REPORT_KEY))
  }
  return findings
}
