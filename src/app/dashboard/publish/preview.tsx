import Link from 'next/link'
import type { Review } from '@/lib/newsletter'
import { PRIMARY, SECONDARY, type Act } from './act'
import { Ask } from './ask'
import { Note } from './note'
import { PostAndEmail } from './post-and-email'
import type { Step } from './send-steps'

const LINK = 'text-accent hover:text-ink disabled:opacity-50'

/** The issue as readers get it. post: its blog post, when there is one. */
export function Preview({ draft, post, empty, refresh, step, setStep, act }: { draft: Review['draft']; post: string | null; empty: string; refresh: string; step: Step | null; setStep: (step: Step | null) => void; act: Act }) {
  const { busy, doing } = act
  const waiting = draft?.status === 'draft'
  return (
    <section aria-label="Preview" className="overflow-hidden rounded-xl border border-edge bg-panel lg:sticky lg:top-28">
      <div className="space-y-3 border-b border-edge px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-sm">
          <p className="min-w-0 break-words text-dim">{draft ? <>From {draft.from}</> : 'Preview'}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href="/dashboard/settings/email" className={LINK}>Change how it looks</Link>
            {waiting && <button onClick={() => setStep('refresh')} disabled={busy} className={LINK}>Update with my latest email settings</button>}
            {draft && <a href={`https://resend.com/broadcasts/${draft.id}`} target="_blank" rel="noreferrer" className={LINK}>{waiting ? 'Edit in Resend' : 'Open in Resend'}</a>}
          </div>
        </div>
        {waiting && step === 'refresh' && (
          <Ask question={refresh}>
            <button onClick={() => act.run('preview', { action: 'draft' }, 'The draft is up to date.')} disabled={busy} className={PRIMARY}>{busy && doing === 'preview' ? 'Updating\u2026' : 'Replace draft'}</button>
            <button onClick={() => setStep(null)} disabled={busy} className={SECONDARY}>Cancel</button>
          </Ask>
        )}
        <Note note={act.note} at="preview" />
      </div>
      {draft?.html || post !== null ? (
        <PostAndEmail post={post} email={draft?.html ?? null} height="h-[75vh] lg:h-[calc(100vh-18.5rem)] lg:min-h-96" />
      ) : (
        <p className="p-8 text-center text-sm text-dim">{draft ? 'Open it in Resend to read it.' : empty}</p>
      )}
    </section>
  )
}
