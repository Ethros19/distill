'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IssueRow } from '@/lib/issues'
import { NEXT_ID } from '@/lib/next-id'
import { DANGER, DELETE, FIELD, PRIMARY, SECONDARY } from '../act'
import { Ask } from '../ask'
import { LastEdited } from '../last-edited'
import { Note } from '../note'
import { post, useAct } from '../use-act'
import { ScreenFrame } from '../../components/screen-frame'

const API = '/api/settings/newsletter-page'
const LINK = 'text-accent hover:text-ink'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** One issue as readers of the web page see it. unsent: where each that hasn't gone out is written. unwritten: the current one has no topic yet. address: where the page is, when it is public. */
export function IssueView({ issues, first, unsent, unwritten, address }: { issues: IssueRow[]; first: string | null; unsent: Record<string, string>; unwritten: boolean; address: string | null }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [id, setId] = useState(first)
  const [asking, setAsking] = useState<'publish' | 'remove' | 'delete' | null>(null)
  const [copied, setCopied] = useState(false)
  /** The preview, and the issue it is of */
  const [shown, setShown] = useState<{ id: string; html: string; problem?: string } | null>(null)
  const act = useAct(
    // Copying has done its own asking by now
    async (body) => ('action' in body ? post(API, body) : undefined),
    () => {
      setAsking(null)
      startRefresh(() => router.refresh())
    },
    refreshing,
  )
  const { busy, note } = act
  const issue = issues.find((i) => i.id === id)

  useEffect(() => {
    if (!id) return
    let current = true
    post(API, { action: 'preview-issue', id }).then(
      ({ html }) => current && setShown({ id, html: String(html) }),
      (e) => current && setShown({ id, html: '', problem: e instanceof Error ? e.message : 'Something went wrong. Try again.' }),
    )
    return () => {
      current = false
    }
    // Again when the page has caught up, because an issue can change with it
  }, [id, issues])

  if (!issue) return <p className="max-w-3xl rounded-xl border border-edge bg-panel p-5 text-sm text-dim">There isn&apos;t an issue to show yet. <Link href="/dashboard/publish" className={LINK}>Write one under Newsletter</Link>, and it shows here as it will look on your web page.</p>

  function choose(next: string) {
    setId(next)
    setAsking(null)
    setCopied(false)
    window.history.replaceState(null, '', `?issue=${next}`)
  }

  const copy = () =>
    act.run('copy', async () => {
      const got = post(API, { action: 'copy', id: issue.id }).then((i) => String(i.html))
      const as = (type: string, text: (html: string) => string) => got.then((html) => new Blob([text(html)], { type }))
      try {
        // Given as promises, because Safari only allows copying at the moment of the click
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': as('text/html', (html) => html),
            'text/plain': as('text/plain', (html) => new DOMParser().parseFromString(html.replace(/<\/(p|h2)>/g, '\n\n'), 'text/html').body.textContent ?? ''),
          }),
        ])
      } catch (e) {
        await got
        throw e instanceof DOMException ? new Error("Your browser didn't allow copying. Try again, or use another browser.") : e
      }
      return {}
    }, '')

  const waiting = unsent[issue.id]
  const forMonday = issue.id === NEXT_ID
  const groups = [
    { label: 'Not published', rows: issues.filter((i) => i.state !== 'live') },
    { label: 'Published', rows: issues.filter((i) => i.state === 'live') },
  ].filter((g) => g.rows.length > 0)
  const status =
    issue.state === 'live' ? (address ? <>Published {day(issue.date)}. <a href={`${address}/${issue.slug}`} target="_blank" rel="noreferrer" className={LINK}>See it on your web page</a></> : <>Published, but your web page isn&apos;t public yet. <Link href="/dashboard/publish/web-page/setup" className={LINK}>Make it public in Page setup</Link></>)
    : issue.state === 'scheduled' ? `Publishes by itself on ${day(issue.date)}, together with its email.`
    : issue.removed ? 'Not published. Someone took it off, so sending the email won\u2019t publish it.'
    : forMonday ? 'Ready for the next issue, which puts it in a draft. You can publish it from then on, or let it publish by itself when you send the email.'
    : waiting ? 'Not published. It publishes by itself when you send the email, or you can publish it now.'
    : 'Not published.'
  const publish = () => act.run('page', { action: 'publish', id: issue.id }, address ? 'Published. That can take a minute to show.' : "Published, but your web page isn't public yet.")
  // One whose email is still to go out is deleted where it is written
  const canDelete = issue.state === 'off' && !waiting && !forMonday
  async function remove() {
    const next = issues.find((i) => i.id !== issue!.id)?.id
    if (!(await act.run('page', { action: 'delete', id: issue!.id }, 'The web page is deleted.'))) return
    if (next) choose(next)
    else setId(null)
  }

  return (
    <div className="space-y-4">
      {unwritten && <p className="text-sm text-ink">The current issue isn&apos;t written yet. <Link href="/dashboard/publish" className={LINK}>Choose its topic</Link>, and it shows here.</p>}
      <section aria-label="Issue on the web page" className="overflow-hidden rounded-xl border border-edge bg-panel">
        <div className="space-y-4 border-b border-edge p-5">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <label className="block min-w-0 flex-1 basis-80 text-sm font-medium text-ink">
              Issue
              <select value={issue.id} disabled={busy} onChange={(e) => choose(e.target.value)} className={`${FIELD} mt-2 block w-full max-w-2xl font-normal`}>
                {groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.rows.map((i) => <option key={i.id} value={i.id}>{i.label ? `${i.label}: ` : ''}{i.headline} ({i.id === NEXT_ID ? 'next issue' : day(i.date)})</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {issue.state === 'off' && !forMonday && <button type="button" onClick={() => (waiting ? setAsking('publish') : publish())} disabled={busy} className={PRIMARY}>Publish</button>}
              {issue.state === 'live' ? <Link href={`/dashboard/publish/web-page/${issue.id}`} className={SECONDARY}>Edit</Link> : waiting && <Link href={waiting} className={SECONDARY}>Edit</Link>}
              <button type="button" onClick={async () => { setCopied(false); setCopied(await copy()) }} disabled={busy} title="Copies the whole issue, ready to paste into a blog on another site" className={SECONDARY}>{copied ? 'Copied' : 'Copy article'}</button>
              {issue.state !== 'off' && <button type="button" aria-expanded={asking === 'remove'} onClick={() => setAsking(asking === 'remove' ? null : 'remove')} disabled={busy} className={SECONDARY}>{issue.state === 'scheduled' ? "Don't publish" : 'Unpublish'}</button>}
              {canDelete && <button type="button" aria-expanded={asking === 'delete'} onClick={() => setAsking(asking === 'delete' ? null : 'delete')} disabled={busy} className={`${DELETE} px-4 py-2`}>Delete</button>}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <p className="text-sm text-dim">{status}</p>
            <LastEdited last={issue.last} />
          </div>
          {asking === 'publish' && (
            <Ask question={address ? 'Publish it now? Anyone can read it before the email goes out.' : 'Publish it now, before the email goes out? Nobody sees it until your web page is public.'}>
              <button type="button" onClick={publish} disabled={busy} className={PRIMARY}>Publish now</button>
              <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          {asking === 'remove' && (
            <Ask question={issue.state === 'scheduled' ? 'Keep it off your web page? Its email still goes out, and its links to this page won\u2019t work. To stop both, cancel the email in Resend instead, then open the issue again under Publish.' : 'Unpublish it? Links to it stop working, also those in its email and on LinkedIn.'}>
              <button type="button" onClick={() => act.run('page', { action: 'remove', id: issue.id }, issue.state === 'scheduled' ? "It won't be published when it is sent." : 'Unpublished. That can take a minute or two to show.')} disabled={busy} className={DANGER}>{issue.state === 'scheduled' ? "Don't publish" : 'Unpublish'}</button>
              <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          {asking === 'delete' && (
            <Ask question="Delete this web page, with any corrections you made to it? You can't undo it, or publish this issue again. If its email went out, that stays under Sent.">
              <button type="button" onClick={remove} disabled={busy} className={DANGER}>{busy ? 'Deleting\u2026' : 'Delete it'}</button>
              <button type="button" onClick={() => setAsking(null)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          <Note note={note} at="page" />
          {note?.bad && <Note note={note} at="copy" />}
        </div>
        {shown?.problem && <p role="alert" className="px-5 py-4 text-sm text-sig-high">{shown.problem}</p>}
        <ScreenFrame title="The issue on your web page" busy={shown?.id !== issue.id} html={shown?.html ?? ''} height={`h-[80vh] transition-opacity motion-reduce:transition-none ${shown?.id === issue.id ? '' : 'opacity-40'}`} />
      </section>
    </div>
  )
}
