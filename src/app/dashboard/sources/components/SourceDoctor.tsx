'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { DoctorReport, Finding } from '@/lib/source-doctor/types'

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
  ok: 'bg-sig-low',
}

function FindingRow({ finding, onFixed }: { finding: Finding; onFixed: (id: string, message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function fix() {
    if (!finding.fix) return
    setBusy(true)
    setResult(null)
    try {
      const res = await fetch('/api/sources/doctor/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: finding.fix.action, params: finding.fix.params, findingId: finding.id }),
      })
      const json = await res.json()
      const outcome = res.ok ? (json as { ok: boolean; message: string }) : { ok: false, message: json.error ?? 'Fix failed' }
      setResult(outcome)
      if (outcome.ok) onFixed(finding.id, outcome.message)
    } catch {
      setResult({ ok: false, message: 'Fix failed' })
    } finally {
      setBusy(false)
    }
  }

  const resolved = finding.resolved
  return (
    <li className="flex gap-3 py-3">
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
            {resolved.by === 'auto' ? (resolved.ok ? 'Fixed automatically: ' : 'Automatic fix failed: ') : 'Fixed: '}
            {resolved.message}
          </p>
        )}
        {result && !result.ok && <p className="text-xs text-sig-high">{result.message}</p>}
      </div>
      <div className="flex shrink-0 items-start gap-2">
        {finding.href && finding.severity !== 'ok' && (
          <Link href={finding.href} className="rounded-md px-2 py-1 text-xs text-accent hover:text-ink">
            Open
          </Link>
        )}
        {finding.fix && finding.severity !== 'ok' && (
          <button
            type="button"
            onClick={fix}
            disabled={busy}
            className="rounded-md border border-edge px-2.5 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
          >
            {busy ? 'Working…' : finding.fix.label}
          </button>
        )}
      </div>
    </li>
  )
}

export function SourceDoctor({ initialReport }: { initialReport: DoctorReport | null }) {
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
      else setReport(json.report as DoctorReport)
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
          f.id === id ? { ...f, severity: 'ok', fix: undefined, resolved: { ok: true, message, by: 'manual' } } : f,
        ),
      },
    )
    router.refresh()
  }

  const open = report?.findings.filter((f) => f.severity !== 'ok') ?? []
  const fixed = report?.findings.filter((f) => f.severity === 'ok') ?? []
  const errors = open.filter((f) => f.severity === 'error').length
  const warnings = open.length - errors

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
            {open.length === 0 ? (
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
