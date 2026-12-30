'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { SynthesisOverlay } from './synthesis-overlay'

const SKIPPED_NOTICE = 'Nothing to synthesize: nothing was processed in the last 7 days.'

export async function triggerSynthesis(): Promise<{
  ok: boolean
  error?: string
  skipped?: boolean
}> {
  const res = await fetch('/api/synthesis', { method: 'POST' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { ok: false, error: data.error ?? 'Synthesis failed' }
  }
  // The API answers 200 with status 'skipped' when there is nothing to
  // synthesize. Surface that instead of silently doing nothing.
  if (data.status === 'skipped') {
    return { ok: true, skipped: true }
  }
  return { ok: true }
}

/** Runs a synthesis on request, then shows it. message: what to tell the person when there is nothing to show. */
export function useRunSynthesis() {
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const router = useRouter()

  /** True when there is a new synthesis */
  async function run(): Promise<boolean> {
    setMessage(null)
    setRunning(true)
    try {
      const result = await triggerSynthesis()
      if (result.ok && !result.skipped) {
        router.push('/dashboard')
        router.refresh()
        return true
      }
      setMessage(result.skipped ? { text: SKIPPED_NOTICE } : { text: result.error ?? 'Synthesis failed', bad: true })
    } catch {
      setMessage({ text: 'An error occurred. Please try again.', bad: true })
    } finally {
      setRunning(false)
    }
    return false
  }

  return { running, message, run }
}

export function RunMessage({ message, className = '' }: { message: { text: string; bad?: boolean } | null; className?: string }) {
  if (!message) return null
  return (
    <p role={message.bad ? 'alert' : 'status'} className={`text-sm ${message.bad ? 'text-sig-high' : 'text-dim'} ${className}`}>
      {message.text}
    </p>
  )
}

/** For a workspace with no synthesis yet. After that it runs weekly, and the settings menu can start one. */
export function RunFirstSynthesis() {
  const { running, message, run } = useRunSynthesis()
  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={running}
        className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {running ? 'Running\u2026' : 'Run Synthesis'}
      </button>
      <RunMessage message={message} />
      <SynthesisOverlay active={running} />
    </>
  )
}
