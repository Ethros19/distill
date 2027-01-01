'use client'

import { useState } from 'react'
import { SECONDARY } from './act'
import { post } from './use-act'

/** Puts the whole article on the clipboard, ready to paste into a blog on another site */
export function CopyArticle({ id, disabled }: { id: string; disabled: boolean }) {
  const [state, setState] = useState<'copying' | 'copied' | null>(null)
  const [problem, setProblem] = useState('')

  async function copy() {
    setState('copying')
    setProblem('')
    const got = post('/api/settings/newsletter-page', { action: 'copy', id }).then((i) => String(i.html))
    const as = (type: string, text: (html: string) => string) => got.then((html) => new Blob([text(html)], { type }))
    try {
      // Given as promises, because Safari only allows copying at the moment of the click
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': as('text/html', (html) => html),
          'text/plain': as('text/plain', (html) => new DOMParser().parseFromString(html.replace(/<\/(p|h2)>/g, '\n\n'), 'text/html').body.textContent ?? ''),
        }),
      ])
      setState('copied')
    } catch (e) {
      setState(null)
      // What went wrong on the server says more than what the browser makes of it
      const reason = await got.then(() => null, (error: unknown) => error)
      const shown = reason ?? (e instanceof DOMException ? new Error("Your browser didn't allow copying. Try again, or use another browser.") : e)
      setProblem(shown instanceof Error ? shown.message : 'Something went wrong. Try again.')
    }
  }

  return (
    <>
      <button type="button" onClick={copy} disabled={disabled || state === 'copying'} title="Copies the whole article, ready to paste into a blog on another site" className={SECONDARY}>{state === 'copied' ? 'Copied' : 'Copy article'}</button>
      {problem && <p role="alert" className="order-last basis-full rounded-lg bg-sig-high/10 px-3 py-2 text-sm text-sig-high">{problem}</p>}
    </>
  )
}
