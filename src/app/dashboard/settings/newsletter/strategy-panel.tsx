'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { STRATEGY_MAX } from '@/lib/strategy'

const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'

const PLACEHOLDER = `Paste your communication strategy, or write it here. For example:

Who we talk to, and what they care about
How we sound, and how we never sound
The themes and opinions we want to be known for`

async function post(body: object): Promise<void> {
  const res = await fetch('/api/settings/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return
  const data = await res.json().catch(() => ({}))
  throw new Error(data.error ?? 'Something went wrong. Try again.')
}

/** canRewrite: there is a newsletter, and it hasn't gone out */
export function StrategyPanel({ strategy: saved, canRewrite }: { strategy: string; canRewrite: boolean }) {
  const router = useRouter()
  const [strategy, setStrategy] = useState(saved)
  const [kept, setKept] = useState(saved)
  const [working, setWorking] = useState<'save' | 'rewrite' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const changed = strategy.trim() !== kept.trim()

  async function run(rewrite: boolean) {
    setWorking(rewrite ? 'rewrite' : 'save')
    setError('')
    setNotice('')
    setConfirming(false)
    try {
      if (changed) {
        await post({ action: 'strategy', strategy })
        setKept(strategy)
      }
      if (rewrite) {
        await post({ action: 'rewrite' })
        router.refresh()
      }
      setNotice(rewrite ? "This week's newsletter is rewritten. Read it below." : 'Saved. The next newsletter and any new LinkedIn post will use it.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setWorking(null)
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-edge bg-panel p-5">
      <div>
        <label htmlFor="strategy" className="text-sm font-medium text-ink">Tone and communication strategy</label>
        <p id="strategy-help" className="mt-1 text-sm text-dim">
          Used for the newsletter and LinkedIn posts only. The overview, radar and chat never see it, so it can&apos;t colour what they tell you. Preferred words and spelling are in{' '}
          <Link href="/dashboard/settings#wording" className="text-accent hover:text-ink">Settings</Link>.
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-sig-high/30 bg-sig-high/10 px-4 py-3 text-sm text-sig-high">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-panel-alt px-4 py-3 text-sm text-ink">{notice}</p>}
      <textarea
        id="strategy"
        aria-describedby="strategy-help strategy-limits"
        rows={12}
        value={strategy}
        maxLength={STRATEGY_MAX}
        disabled={working !== null}
        placeholder={PLACEHOLDER}
        onChange={(e) => {
          setStrategy(e.target.value)
          setNotice('')
        }}
        className="block w-full resize-y rounded-lg border border-edge bg-canvas px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
      />
      <div id="strategy-limits" className="flex flex-wrap justify-between gap-2 text-xs text-muted">
        <p>It guides the writing but is never quoted. Facts still come only from the news.</p>
        <p>{strategy.length.toLocaleString('en')} of {STRATEGY_MAX.toLocaleString('en')} characters</p>
      </div>
      {confirming ? (
        <div className="space-y-3 rounded-lg bg-panel-alt p-4">
          <p className="text-sm text-ink">Rewrite this week&apos;s newsletter? This replaces the draft, any changes made in Resend, and LinkedIn posts written from it. Nothing is sent.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => run(true)} className={PRIMARY}>Rewrite it</button>
            <button type="button" onClick={() => setConfirming(false)} className={SECONDARY}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => run(false)} disabled={!changed || working !== null} className={PRIMARY}>{working === 'save' ? 'Saving\u2026' : 'Save'}</button>
          {canRewrite && (
            <button type="button" onClick={() => setConfirming(true)} disabled={working !== null} className={SECONDARY}>
              {working === 'rewrite' ? 'Rewriting\u2026' : changed ? "Save and rewrite this week's newsletter" : "Rewrite this week's newsletter"}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
