'use client'

import { useState } from 'react'
import type { AgentBriefPayload } from '@/lib/agent-brief'

type CopyTarget = 'brief' | 'prompt'

function formatDrafted(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function AgentHandoffPanel({
  signalId,
  initial,
  linearPending,
}: {
  signalId: string
  initial: AgentBriefPayload
  /** Linear is set up and this signal hasn't been pushed yet */
  linearPending: boolean
}) {
  const [payload, setPayload] = useState(initial)
  const [drafting, setDrafting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<CopyTarget | null>(null)
  const [open, setOpen] = useState(false)

  async function handleDraft() {
    setDrafting(true)
    setError(null)
    try {
      const res = await fetch(`/api/signals/${signalId}/agent-brief`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Could not draft the brief')
        return
      }
      setPayload(data as AgentBriefPayload)
      setOpen(true)
    } catch {
      setError('Could not draft the brief')
    } finally {
      setDrafting(false)
    }
  }

  async function handleCopy(target: CopyTarget) {
    setError(null)
    try {
      await navigator.clipboard.writeText(target === 'brief' ? payload.brief : payload.prompt)
      setCopied(target)
      setTimeout(() => setCopied((current) => (current === target ? null : current)), 2000)
    } catch {
      setError('Copy failed. Open the preview and copy the text by hand.')
      setOpen(true)
    }
  }

  const spec = payload.spec
  const buttonClass =
    'inline-flex items-center gap-1.5 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium text-dim transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-50'

  return (
    <div className="space-y-3 rounded-xl border border-edge bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {spec ? (
            <>
              <p className="text-sm font-medium text-ink">{spec.title}</p>
              <p className="text-xs text-muted">
                {spec.acceptance_criteria.length} acceptance criteri{spec.acceptance_criteria.length === 1 ? 'on' : 'a'}
                {spec.open_questions.length > 0 && (
                  <>
                    {' '}
                    &middot; {spec.open_questions.length} open question{spec.open_questions.length === 1 ? '' : 's'}
                  </>
                )}
                {spec.evidence_quotes.length > 0 && (
                  <>
                    {' '}
                    &middot; {spec.evidence_quotes.length} customer quote{spec.evidence_quotes.length === 1 ? '' : 's'}
                  </>
                )}
                {payload.generatedAt && (
                  <>
                    {' '}
                    &middot; drafted{' '}
                    <time dateTime={payload.generatedAt} suppressHydrationWarning>
                      {formatDrafted(payload.generatedAt)}
                    </time>
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="text-sm text-dim">
              Draft a scoped task brief with acceptance criteria and customer quotes, then hand it to Claude Code or
              another coding agent. Until then, copying gives a basic brief built from the signal.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleDraft} disabled={drafting} className={buttonClass}>
            <SparkIcon />
            {drafting ? 'Drafting…' : spec ? 'Redraft' : 'Draft brief'}
          </button>
          <button type="button" onClick={() => handleCopy('brief')} className={buttonClass}>
            {copied === 'brief' ? <CheckIcon /> : <CopyIcon />}
            {copied === 'brief' ? 'Copied' : 'Copy brief'}
          </button>
          <button type="button" onClick={() => handleCopy('prompt')} className={buttonClass}>
            {copied === 'prompt' ? <CheckIcon /> : <TerminalIcon />}
            {copied === 'prompt' ? 'Copied' : 'Copy Claude Code prompt'}
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-sig-high">{error}</p>}

      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group">
        <summary className="cursor-pointer select-none text-xs font-medium text-muted transition-colors hover:text-ink">
          {open ? 'Hide preview' : 'Preview brief'}
        </summary>
        <pre className="mt-2 max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-edge bg-panel-alt p-3 font-mono text-xs leading-relaxed text-dim">
          {payload.brief}
        </pre>
      </details>

      <p className="text-xs text-muted">
        Paste the prompt into Claude Code in your repo, or let an agent fetch it with the MCP tool{' '}
        <code className="font-mono">get_agent_brief</code>.
        {linearPending && spec && ' Push to Linear will use this brief for the issue.'}
      </p>
    </div>
  )
}

function SparkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0" aria-hidden>
      <path
        d="M8 1.5l1.4 3.6 3.6 1.4-3.6 1.4L8 11.5 6.6 7.9 3 6.5l3.6-1.4L8 1.5zM12.5 10.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0" aria-hidden>
      <rect x="5" y="5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 11V3.5A1.5 1.5 0 014.5 2H11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0" aria-hidden>
      <path d="M3 8.5L6.5 12L13 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function TerminalIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0" aria-hidden>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.5 6l2 2-2 2M8.5 10.5h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
