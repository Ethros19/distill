'use client'

import { useState } from 'react'
import { ScreenFrame } from '../components/screen-frame'

/** The blog post first, since the email leads to it, and the email beside it. post: null when there is only the email. */
export function PostAndEmail({ post, email, height }: { post: string | null; email: string | null; height: string }) {
  const [asked, setShown] = useState<'post' | 'email'>('post')
  const shown = post === null ? 'email' : asked
  const html = shown === 'post' ? post : email
  const choice = post !== null && (
    <div role="group" aria-label="Show" className="flex rounded-lg border border-edge p-0.5">
      {(['post', 'email'] as const).map((s) => (
        <button key={s} type="button" aria-pressed={shown === s} onClick={() => setShown(s)} className={`min-h-9 rounded-md px-3 text-sm font-medium ${shown === s ? 'bg-accent text-white' : 'text-dim hover:text-ink'}`}>
          {s === 'post' ? 'Blog post' : 'Email'}
        </button>
      ))}
    </div>
  )
  // A new frame for each, so neither opens where the other was scrolled to
  return html === null
    ? <>{choice && <div className="border-b border-edge-dim px-4 py-2">{choice}</div>}<p className="p-8 text-center text-sm text-dim">Open it in Resend to read it.</p></>
    : <ScreenFrame key={shown} title={shown === 'post' ? 'Blog post preview' : 'Email preview'} html={html} height={height}>{choice}</ScreenFrame>
}
