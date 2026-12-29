/** Source doctor: diagnoses intake connections and repairs what it safely can. */

export type SourceType = 'calls' | 'email' | 'work' | 'feeds' | 'pipeline'

/** info: a suggestion; nothing is wrong */
export type Severity = 'ok' | 'info' | 'warning' | 'error'

export type FixAction =
  | 'retry_unprocessed'
  | 'repoll_feed'
  | 'update_feed_url'
  | 'enable_feed'
  | 'keep_feed_off'
  | 'keep_quiet_feed'
  | 'disable_feed'
  | 'remove_feed'
  | 'granola_sync'
  | 'granola_remove_missing_folders'
  | 'resend_enable_webhook'
  | 'remove_undecryptable_secret'

/** Fixes that change nothing but retry work; the daily run applies these itself */
export const SAFE_FIXES: ReadonlySet<FixAction> = new Set<FixAction>([
  'retry_unprocessed',
  'repoll_feed',
  'granola_sync',
])

export interface Fix {
  action: FixAction
  label: string
  params?: Record<string, string>
  /** Ask this before running it (for fixes that can't be undone) */
  confirm?: string
}

export interface Finding {
  /** Stable per problem, e.g. "feed:<id>:error" */
  id: string
  sourceType: SourceType
  sourceName: string
  severity: Severity
  title: string
  detail?: string
  fix?: Fix
  /** Other ways to deal with it, shown after the main fix */
  moreFixes?: Fix[]
  /** Where to go to fix it by hand */
  href?: string
  /** Raw error (credentials redacted) when the doctor couldn't classify it */
  unknownError?: string
  /** Plain-English explanation from the LLM, for unknown errors */
  explanation?: string
  /** Set once this finding's fix has been applied, by the daily run or a person */
  resolved?: { ok: boolean; message: string; by: 'auto' | 'manual' }
}

export interface DoctorReport {
  ranAt: string
  trigger: 'manual' | 'cron'
  findings: Finding[]
}

/** The worst open problem with a kind of source, if any. Decides whether its card can say "Connected". */
export function openProblem(report: DoctorReport | null, type: string): Finding | null {
  const open = report?.findings.filter((f) => f.sourceType === type && f.severity !== 'ok' && f.severity !== 'info') ?? []
  return open.find((f) => f.severity === 'error') ?? open[0] ?? null
}

export interface FixResult {
  ok: boolean
  message: string
  /** What to offer next when the fix didn't work */
  next?: Fix[]
}

export function disableFeedFix(feedId: string): Fix {
  return { action: 'disable_feed', label: 'Turn off', params: { feedId } }
}

export function removeFeedFix(feedId: string, name: string): Fix {
  return {
    action: 'remove_feed',
    label: 'Remove',
    params: { feedId },
    confirm: `Remove "${name}"? Items it already brought in are kept.`,
  }
}

/** Strip anything that looks like a credential before showing or sending an error */
export function redact(text: string): string {
  return text
    .replace(/\b(grn|re|lin_api|sk-ant|sk|whsec|fol|not)_[A-Za-z0-9_-]{6,}/g, (m) =>
      m.startsWith('fol_') || m.startsWith('not_') ? m : '[redacted]',
    )
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/postgres(ql)?:\/\/[^\s]+/gi, '[redacted database url]')
}
