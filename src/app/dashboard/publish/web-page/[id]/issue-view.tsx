'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IssueRow } from '@/lib/issues'
import { ScreenFrame } from '../../../components/screen-frame'
import { DANGER, DELETE, PRIMARY, SECONDARY } from '../../act'
import { Ask } from '../../ask'
import { CopyArticle } from '../../copy-article'
import { LastEdited } from '../../last-edited'
import { Note } from '../../note'
import { post, useAct } from '../../use-act'
import { day } from '../../when'

const LINK = 'text-accent hover:text-ink'

/** An issue whose own words can't change here any more: an article that was emailed, or a survey of the news. Only its web page can. waiting: its email is still to go out. address: where the page is, when it is public. */
export function IssueView({ issue, html, email, waiting, address }: { issue: IssueRow; html: string | null; email: { state: 'scheduled' | 'sent'; at: string | null } | null; waiting: boolean; address: string | null }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [asking, setAsking] = useState<'publish' | 'remove' | 'delete' | null>(null)
  const act = useAct(
    (body) => post('/api/settings/newsletter-page', { ...body, id: issue.id }),
    () => {
      setAsking(null)
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
  const { busy, note } = act
  const { state } = issue
  const ask = (what: NonNullable<typeof asking>) => setAsking(asking === what ? null : what)
  const cancel = <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>

  const status =
    state === 'live' ? <>Published {day(issue.date)}. {address ? <a href={`${address}/${issue.slug}`} target="_blank" rel="noreferrer" className={LINK}>See it on your web page.</a> : <>Your web page isn&apos;t public yet. <Link href="/dashboard/publish/web-page/setup" className={LINK}>Make it public in Page setup</Link></>}</>
    : state === 'scheduled' ? `Publishes by itself on ${day(issue.date)}, together with its email.`
    : issue.deleted ? 'Its web page was deleted.'
    : waiting && !issue.removed ? <>Not published. It is when you send the <Link href="/dashboard/publish/newsletter" className={LINK}>newsletter</Link>, or you can publish it now.</>
    : 'Not published.'
  const sent = email && (email.state === 'scheduled' ? 'Its email is scheduled.' : `Emailed${email.at ? ` ${day(email.at)}` : ''}.`)

  return (
    <section aria-label="Issue on the web page" className="overflow-hidden rounded-xl border border-edge bg-panel">
      <div className="space-y-4 border-b border-edge p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
          <h3 className="min-w-0 max-w-[40ch] flex-1 basis-80 text-balance break-words font-display text-3xl leading-[1.15] text-ink">{issue.headline}</h3>
          <div className="flex flex-wrap gap-2">
            {state === 'off' && !issue.deleted && <button type="button" aria-expanded={asking === 'publish'} onClick={() => ask('publish')} disabled={busy} className={PRIMARY}>Publish</button>}
            {state === 'live' && <Link href={`/dashboard/publish/web-page/${issue.id}/edit`} className={SECONDARY}>Edit</Link>}
            <CopyArticle id={issue.id} disabled={busy} />
            {state !== 'off' && <button type="button" aria-expanded={asking === 'remove'} onClick={() => ask('remove')} disabled={busy} className={SECONDARY}>{state === 'scheduled' ? "Don't publish" : 'Unpublish'}</button>}
            {state === 'off' && !waiting && !issue.deleted && <button type="button" aria-expanded={asking === 'delete'} onClick={() => ask('delete')} disabled={busy} className={`${DELETE} px-4 py-2`}>Delete</button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="text-sm text-dim">{status} {sent}</p>
          <LastEdited last={issue.last} />
        </div>
        {asking === 'publish' && (
          <Ask question={address ? 'Publish it now? Anyone can read it on your web page.' : 'Publish it now? Nobody sees it until your web page is public.'}>
            <button type="button" onClick={() => act.run('page', { action: 'publish' }, `Published.${address ? ' That can take a minute to show.' : ''}`)} disabled={busy} className={PRIMARY}>Publish now</button>
            {cancel}
          </Ask>
        )}
        {asking === 'remove' && (
          <Ask question={state === 'scheduled' ? 'Keep it off your web page? Its email still goes out, and its links to this page won\u2019t work. To stop both, cancel the email in Resend instead, then reload this page.' : 'Unpublish it? Links to it stop working, also those in its email and on LinkedIn.'}>
            <button type="button" onClick={() => act.run('page', { action: 'remove' }, state === 'scheduled' ? "It won't be published when it is sent." : 'Unpublished. That can take a minute or two to show.')} disabled={busy} className={DANGER}>{state === 'scheduled' ? "Don't publish" : 'Unpublish'}</button>
            {cancel}
          </Ask>
        )}
        {asking === 'delete' && (
          <Ask question="Delete this web page, with any corrections you made to it? You can't undo it, or publish this issue again. If its email went out, that stays under Sent.">
            <button
              type="button"
              onClick={async () => {
                if (await act.run('page', { action: 'delete' }, 'The web page is deleted.')) router.push('/dashboard/publish/web-page')
              }}
              disabled={busy}
              className={DANGER}
            >
              {busy ? 'Deleting\u2026' : 'Delete it'}
            </button>
            {cancel}
          </Ask>
        )}
        <Note note={note} at="page" />
      </div>
      {html === null ? <p className="p-8 text-center text-sm text-dim">There is nothing to show.</p> : <ScreenFrame title="The issue on your web page" html={html} height="h-[80vh]" />}
    </section>
  )
}
