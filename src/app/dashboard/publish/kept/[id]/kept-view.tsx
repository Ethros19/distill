'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DANGER, DELETE, PRIMARY, SECONDARY } from '../../act'
import { Ask } from '../../ask'
import { Note } from '../../note'
import { PostAndEmail } from '../../post-and-email'
import { post, useAct } from '../../use-act'

/** One of the issues to choose from, to read. It can be changed once it is picked. place: where it goes then. */
export function KeptView({ id, subject, topic, post: blogPost, html, place, survey }: { id: string; subject: string; topic: string; post: string | null; html: string; place: 'draft' | 'next'; survey: boolean }) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const act = useAct((body) => post('/api/settings/newsletter', body), () => {}, false)
  const { busy, doing } = act
  const done = (to: string) => {
    router.push(to)
    router.refresh()
  }

  return (
    <div className="space-y-6">
      <Link href="/dashboard/publish" className="inline-block text-sm text-accent hover:text-ink">Back to the newsletter</Link>
      <header className="grid items-start gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{subject}</h3>
          <p className="mt-3 max-w-2xl text-sm text-dim"><span className="font-medium text-ink">One to choose from.</span> {topic}</p>
          <p className="mt-1 max-w-2xl text-sm text-dim">{survey ? 'This issue is a survey of the news. Choose Single topic there first to use this one.' : `Use it and it ${place === 'draft' ? 'goes in the draft' : 'becomes the next issue'}, where you can change it. The one it replaces stays to choose from.`}</p>
        </div>
        <div className="space-y-3 lg:max-w-sm">
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              disabled={busy || survey}
              className={PRIMARY}
              onClick={async () => {
                if (await act.run('use', { action: 'use-choice', id }, 'Swapped.')) done(place === 'draft' ? '/dashboard/publish' : '/dashboard/publish/next')
              }}
            >
              {busy && doing === 'use' ? 'Swapping\u2026' : 'Use this one'}
            </button>
            <button type="button" disabled={busy} aria-expanded={asking} onClick={() => setAsking(!asking)} className={`${DELETE} px-4 py-2`}>Delete</button>
          </div>
          {asking && (
            <Ask question="Delete this issue, with its words and any take? You can't undo it.">
              <button
                type="button"
                disabled={busy}
                className={DANGER}
                onClick={async () => {
                  if (await act.run('use', { action: 'delete-choice', id }, 'Deleted.')) done('/dashboard/publish')
                }}
              >
                Delete it
              </button>
              <button type="button" onClick={() => setAsking(false)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          <Note note={act.note} at="use" />
        </div>
      </header>
      <section aria-label="Preview" className="max-w-4xl overflow-hidden rounded-xl border border-edge bg-panel">
        <PostAndEmail post={blogPost} email={html} height="h-[80vh]" />
      </section>
    </div>
  )
}
