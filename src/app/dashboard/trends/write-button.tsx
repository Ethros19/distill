'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Step } from '@/lib/trends'

/** Writing takes a few requests, since a quarter is too much news for one */
export function WriteButton({ quarter, label }: { quarter: string; label: string }) {
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const router = useRouter()

  async function write() {
    setError('')
    setProgress('Reading the weeks…')
    try {
      let ready = -1
      while (true) {
        const res = await fetch('/api/trends', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quarter }),
        })
        const step = (await res.json().catch(() => ({}))) as Partial<{ error: string }> & Partial<Step>
        if (!res.ok) throw new Error(step.error)
        if (step.status === 'written') break
        if (step.status === 'too-early') throw new Error('There is not enough news yet. A trend needs at least three finished weeks.')
        if (step.status !== 'reading' || step.ready! <= ready) throw new Error()
        ready = step.ready!
        setProgress(ready < step.total! ? `Read ${ready} of ${step.total} weeks…` : 'Comparing the weeks. This takes a minute or two…')
      }
      router.refresh()
    } catch (err) {
      setError((err instanceof Error && err.message) || 'The report could not be written. Try again.')
    } finally {
      setProgress('')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={write}
        disabled={progress !== ''}
        className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {progress ? 'Writing…' : label}
      </button>
      <p role="status" className="text-sm text-dim">{progress && `${progress} Keep this page open.`}</p>
      {error && <p role="alert" className="text-sm text-sig-high">{error}</p>}
    </div>
  )
}
