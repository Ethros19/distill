'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { DoctorReport, Finding, Fix, FixResult } from '@/lib/source-doctor/types'

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)} days ago`
}

const DOT: Record<Finding['severity'], string> = {
  error: 'bg-sig-high',
  warning: 'bg-accent',
  info: 'bg-muted',
  ok: 'bg-sig-low',
}

function FindingRow({ finding, onFixed }: { finding: Finding; onFixed: (id: string, message: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Fix | null>(null)
  const [result, setResult] = useState<FixResult | null>(null)

  // A fix that didn't work can suggest what to try instead
  const fixes = [...(finding.fix ? [finding.fix] : []), ...(finding.moreFixes ?? [])]
  for (const next of result?.next ?? []) {
    if (!fixes.some((f) => f.action === next.action)) fixes.push(next)
  }

  async function apply(fix: Fix) {
    setConfirming(null)
    setBusy(fix.action)
    setResult(null)
    try {
      const res = await fetch('/api/sources/doctor/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: fix.action, params: fix.params, findingId: finding.id }),
      })
      const json = await res.json()
      const outcome: FixResult = res.ok ? json : { ok: false, message: json.error ?? 'Fix failed' }
      setResult(outcome)
      if (outcome.ok) onFixed(finding.id, outcome.message)
    } catch {
      setResult({ ok: false, message: 'Fix failed' })
    } finally {
      setBusy(null)
    }
  }

  const resolved = finding.resolved
  return (
    <li className="flex flex-wrap gap-3 py-3 sm:flex-nowrap">
      <span className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${DOT[finding.severity]}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm text-ink">
          <span className="text-dim">{finding.sourceName} · </span>
          {finding.title}
        </p>
        {finding.detail && <p className="whitespace-pre-line break-words text-xs text-muted">{finding.detail}</p>}
        {finding.unknownError && !finding.explanation && (
          <p className="break-words font-mono text-[11px] text-muted">{finding.unknownError}</p>
        )}
        {finding.explanation && (
          <p className="rounded-md border border-edge-dim bg-canvas px-2 py-1.5 text-xs text-dim">
            <span className="font-medium text-ink">Likely cause: </span>
            {finding.explanation}
            {finding.unknownError && (
              <span className="mt-1 block break-words font-mono text-[10px] text-muted">{finding.unknownError}</span>
            )}
          </p>
        )}
        {resolved && (
          <p className={`text-xs ${resolved.ok ? 'text-sig-low' : 'text-sig-high'}`}>
            {resolved.by === 'auto' ? (resolved.ok ? 'Fixed automatically: ' : 'Automatic fix failed: ') : /:(works-off|quiet|quiet-topics)$/.test(finding.id) ? '' : 'Fixed: '}
            {resolved.message}
          </p>
        )}
        {result && !result.ok && <p className="text-xs text-sig-high">{result.message}</p>}
        {confirming && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-ink">{confirming.confirm}</span>
            <button
              type="button"
              onClick={() => apply(confirming)}
              className="rounded-md bg-sig-high/10 px-2.5 py-1 font-medium text-sig-high hover:opacity-80"
            >
              {confirming.label}
            </button>
            <button type="button" onClick={() => setConfirming(null)} className="px-1 text-muted hover:text-ink">
              Cancel
            </button>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-start gap-2">
        {finding.href && finding.severity !== 'ok' && (
          <Link href={finding.href} className="rounded-md px-2 py-1 text-xs text-accent hover:text-ink">
            Open
          </Link>
        )}
        {finding.severity !== 'ok' &&
          !confirming &&
          fixes.map((fix) => (
            <button
              key={fix.action}
              type="button"
              onClick={() => (fix.confirm ? setConfirming(fix) : apply(fix))}
              disabled={busy !== null}
              className={`rounded-md border border-edge px-2.5 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt disabled:opacity-50 ${
                fix.action === 'remove_feed' ? 'hover:text-sig-high' : 'hover:text-ink'
              }`}
            >
              {busy === fix.action ? 'Working…' : fix.label}
            </button>
          ))}
      </div>
    </li>
  )
}

export function SourceDoctor({ initialReport, feedsOn }: { initialReport: DoctorReport | null; feedsOn: string[] }) {
  const [report, setReport] = useState(initialReport)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function run() {
    setRunning(true)
    setError(null)
    try {
      const res = await fetch('/api/sources/doctor', { method: 'POST' })
      const json = await res.json()
      if (!res.ok) setError(json.error ?? 'The source doctor could not run')
      else {
        setReport(json.report as DoctorReport)
        // The list below shows what was found too
        router.refresh()
      }
    } catch {
      setError('The source doctor could not run')
    } finally {
      setRunning(false)
    }
  }

  function onFixed(id: string, message: string) {
    setReport((r) =>
      r && {
        ...r,
        findings: r.findings.map((f) =>
          f.id === id ? { ...f, severity: 'ok', fix: undefined, moreFixes: undefined, resolved: { ok: true, message, by: 'manual' } } : f,
        ),
      },
    )
    router.refresh()
  }

  // Turned on from the list since the last check
  const settled = (f: Finding) => f.severity === 'info' && feedsOn.includes(f.fix?.params?.feedId ?? '')
  const open = report?.findings.filter((f) => f.severity !== 'ok' && !settled(f)) ?? []
  const fixed = report?.findings.filter((f) => f.severity === 'ok') ?? []
  const errors = open.filter((f) => f.severity === 'error').length
  const suggestions = open.filter((f) => f.severity === 'info').length
  const warnings = open.length - errors - suggestions

  return (
    <section className="rounded-xl border border-edge bg-panel p-5" aria-labelledby="doctor-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="doctor-heading" className="text-sm font-medium text-ink">
            Source doctor
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            {report
              ? `Last check ${timeAgo(report.ranAt)}${report.trigger === 'cron' ? ' (daily run)' : ''}. `
              : 'Not run yet. '}
            Runs every day and retries failed syncs and polls by itself; anything that changes your setup waits for you.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {running ? 'Checking…' : 'Run checks'}
        </button>
      </div>

      {error && <p className="mt-3 text-xs text-sig-high">{error}</p>}

      {report && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            {errors + warnings === 0 ? (
              <span className="flex items-center gap-1.5 text-sig-low">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-sig-low" />
                All connected sources look healthy
              </span>
            ) : (
              <>
                {errors > 0 && (
                  <span className="flex items-center gap-1.5 text-sig-high">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-sig-high" />
                    {errors} problem{errors === 1 ? '' : 's'}
                  </span>
                )}
                {warnings > 0 && (
                  <span className="flex items-center gap-1.5 text-accent">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />
                    {warnings} warning{warnings === 1 ? '' : 's'}
                  </span>
                )}
              </>
            )}
            {suggestions > 0 && (
              <span className="flex items-center gap-1.5 text-dim">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-muted" />
                {suggestions} suggestion{suggestions === 1 ? '' : 's'}
              </span>
            )}
            {fixed.length > 0 && (
              <span className="flex items-center gap-1.5 text-muted">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-sig-low" />
                {fixed.length} fixed
              </span>
            )}
          </div>

          {(open.length > 0 || fixed.length > 0) && (
            <ul className="mt-2 divide-y divide-edge-dim">
              {[...open, ...fixed].map((f) => (
                <FindingRow key={f.id} finding={f} onFixed={onFixed} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
