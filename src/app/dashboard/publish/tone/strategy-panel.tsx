'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { STRATEGY_MAX, strategyChatPrompt } from '@/lib/strategy'
import { RichTextEditor } from '../../components/rich-text-editor'
import { InView } from '../note'
import { useKept } from '../use-kept'
import { setDraft } from '../../chat/lib/chat-store'

const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'

const PLACEHOLDER = `Paste your communication strategy, or write it here. For example:

Who we talk to, and what they care about
How we sound, and how we never sound
The themes and opinions we want to be known for`

async function post<T>(body: object): Promise<T> {
  const res = await fetch('/api/settings/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data
  throw new Error(data.error ?? 'Something went wrong. Try again.')
}

/** canRewrite: there is a newsletter, and it hasn't gone out */
export function StrategyPanel({ strategy: saved, canRewrite }: { strategy: string; canRewrite: boolean }) {
  const router = useRouter()
  const [kept, setKept] = useState(saved)
  // Still here after going to chat, or to another page
  const [strategy, setStrategy] = useKept('strategy', kept)
  const [working, setWorking] = useState<'save' | 'redraft' | 'rewrite' | null>(null)
  const [confirming, setConfirming] = useState(false)
  /** What was in the box before a redraft */
  const [original, setOriginal] = useState<string | null>(null)
  const [questions, setQuestions] = useState<string[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [rewritten, setRewritten] = useState(false)
  const changed = strategy.trim() !== kept.trim()
  const tooLong = strategy.length > STRATEGY_MAX

  async function run(rewrite: boolean) {
    setWorking(rewrite ? 'rewrite' : 'save')
    setRewritten(false)
    setError('')
    setNotice('')
    setConfirming(false)
    try {
      if (changed) {
        await post({ action: 'strategy', strategy })
        setKept(strategy)
        setQuestions([])
      }
      if (rewrite) {
        await post({ action: 'rewrite' })
        router.refresh()
      }
      setRewritten(rewrite)
      setNotice(rewrite ? "This week's newsletter is rewritten." : 'Saved. The next newsletter and any new LinkedIn post will use it.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setWorking(null)
    }
  }

  async function redraft() {
    setWorking('redraft')
    setRewritten(false)
    setError('')
    setNotice('')
    setConfirming(false)
    try {
      const better = await post<{ strategy: string; questions: string[] }>({ action: 'redraft', strategy })
      setOriginal(strategy)
      setStrategy(better.strategy)
      setQuestions(better.questions)
      setNotice('Here is a redraft. Change anything you like, then save it.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setWorking(null)
    }
  }

  function undo() {
    if (original === null) return
    setStrategy(original)
    setOriginal(null)
    setQuestions([])
    setNotice('Your own version is back.')
  }

  function openChat() {
    setDraft(strategyChatPrompt(strategy))
    router.push('/dashboard/chat')
  }

  return (
    <div className="space-y-4 rounded-xl border border-edge bg-panel p-5">
      <RichTextEditor
        labelledBy="strategy-label"
        describedBy="strategy-help strategy-limits"
        value={strategy}
        disabled={working !== null}
        placeholder={PLACEHOLDER}
        onChange={(markdown) => {
          setStrategy(markdown)
          setNotice('')
        }}
      />
      <div id="strategy-limits" className="flex flex-wrap justify-between gap-2 text-xs text-muted">
        <p>It guides the writing but is never quoted. Facts still come only from the news.</p>
        <p className={tooLong ? 'font-medium text-sig-high' : undefined}>{strategy.length.toLocaleString('en')} of {STRATEGY_MAX.toLocaleString('en')} characters</p>
      </div>
      {questions.length > 0 && (
        <div className="rounded-lg bg-panel-alt px-4 py-3 text-sm text-ink">
          <p className="font-medium">To make it stronger, add your answers to the text and redraft again:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-dim">
            {questions.map((q) => <li key={q}>{q}</li>)}
          </ul>
        </div>
      )}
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
          <button type="button" onClick={() => run(false)} disabled={!changed || tooLong || working !== null} className={PRIMARY}>{working === 'save' ? 'Saving\u2026' : 'Save'}</button>
          <button type="button" onClick={redraft} disabled={!strategy.trim() || tooLong || working !== null} className={SECONDARY}>{working === 'redraft' ? 'Redrafting\u2026' : 'Redraft'}</button>
          {original !== null && <button type="button" onClick={undo} disabled={working !== null} className={SECONDARY}>Undo redraft</button>}
          {canRewrite && (
            <button type="button" onClick={() => setConfirming(true)} disabled={tooLong || working !== null} className={SECONDARY}>
              {working === 'rewrite' ? 'Rewriting\u2026' : changed ? "Save and rewrite this week's newsletter" : "Rewrite this week's newsletter"}
            </button>
          )}
        </div>
      )}
      {/* Under the buttons, since the text above can be longer than the screen */}
      {(error || notice) && (
        <InView when={error || notice}>
          {error && <p role="alert" className="rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{error}</p>}
          {notice && <p role="status" className="rounded-lg bg-panel-alt px-3 py-2 text-sm text-ink">{notice}{rewritten && <> <Link href="/dashboard/publish" className="text-accent hover:text-ink">Read it</Link></>}</p>}
        </InView>
      )}
      <p className="text-xs leading-relaxed text-muted">
        Rough notes are fine. Redraft turns them into a short guide that starts with why you do what you do, and nothing is saved until you save it. Want to talk it through against this week&apos;s news?{' '}
        <button type="button" onClick={openChat} disabled={!strategy.trim() || tooLong || working !== null} className="font-medium text-accent hover:text-ink disabled:opacity-50">Open it in chat</button>. Your question is filled in ready to send, and the answer ends with a full version to paste back here.
      </p>
    </div>
  )
}
