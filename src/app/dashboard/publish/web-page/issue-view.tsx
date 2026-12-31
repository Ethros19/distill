'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IssueRow } from '@/lib/issues'
import { FIELD, PRIMARY, SECONDARY } from '../act'
import { Ask } from '../ask'
import { Note } from '../note'
import { post, useAct } from '../use-act'

const API = '/api/settings/newsletter-page'
const LINK = 'text-accent hover:text-ink'
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** One issue as readers of the web page see it. unsent: where each that hasn't gone out is written. unwritten: this week's has no topic yet. address: where the page is, when it is public. */
export function IssueView({ issues, first, unsent, unwritten, address }: { issues: IssueRow[]; first: string | null; unsent: Record<string, string>; unwritten: boolean; address: string | null }) {
  const router = useRouter()
  const [refreshing, startRefresh] = useTransition()
  const [id, setId] = useState(first)
  const [asking, setAsking] = useState(false)
  const [copied, setCopied] = useState(false)
  /** The preview, and the issue it is of */
  const [shown, setShown] = useState<{ id: string; html: string; problem?: string } | null>(null)
  const act = useAct(
    // Copying has done its own asking by now
    async (body) => ('action' in body ? post(API, body) : undefined),
    () => {
      setAsking(false)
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
    setAsking(false)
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
  const groups = [
    { label: 'Not on the page yet', rows: issues.filter((i) => i.state !== 'live') },
    { label: 'On the page', rows: issues.filter((i) => i.state === 'live') },
  ].filter((g) => g.rows.length > 0)
  const status =
    issue.state === 'live' ? (address ? <>On the page since {day(issue.date)}. <a href={`${address}/${issue.slug}`} target="_blank" rel="noreferrer" className={LINK}>See it there</a></> : <>On the page, which isn&apos;t public yet. <Link href="/dashboard/publish/web-page/setup" className={LINK}>Page setup</Link></>)
    : issue.state === 'scheduled' ? `Goes on the page when it is sent, ${day(issue.date)}.`
    : issue.removed ? 'Taken off the page. Sending it won\u2019t put it back.'
    : waiting ? 'Goes on the page by itself when you send it.'
    : 'Not on the page.'
  const put = () => act.run('page', { action: 'publish', id: issue.id }, address ? 'It is on the page. That can take a minute to show.' : "It is on the page, which isn't public yet.")

  return (
    <div className="space-y-4">
      {unwritten && <p className="text-sm text-ink">This week&apos;s issue isn&apos;t written yet. <Link href="/dashboard/publish" className={LINK}>Choose its topic</Link>, and it shows here.</p>}
      <section aria-label="Issue on the web page" className="overflow-hidden rounded-xl border border-edge bg-panel">
        <div className="space-y-4 border-b border-edge p-5">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <label className="block min-w-0 flex-1 basis-80 text-sm font-medium text-ink">
              Issue
              <select value={issue.id} disabled={busy} onChange={(e) => choose(e.target.value)} className={`${FIELD} mt-2 block w-full max-w-2xl font-normal`}>
                {groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.rows.map((i) => <option key={i.id} value={i.id}>{i.label ? `${i.label}: ` : ''}{i.headline} ({day(i.date)})</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={async () => { setCopied(false); setCopied(await copy()) }} disabled={busy} className={PRIMARY}>{copied ? 'Copied' : 'Copy for my website'}</button>
              {issue.state === 'live' ? <Link href={`/dashboard/publish/web-page/${issue.id}`} className={SECONDARY}>Edit</Link> : waiting && <Link href={waiting} className={SECONDARY}>Edit</Link>}
              {issue.state === 'off' ? (
                <button type="button" onClick={() => (waiting ? setAsking(true) : put())} disabled={busy} className={SECONDARY}>Put on the page</button>
              ) : (
                <button type="button" onClick={() => act.run('page', { action: 'remove', id: issue.id }, 'It is off the page. That can take a minute or two to show.')} disabled={busy} className={SECONDARY}>{issue.state === 'scheduled' ? 'Keep off the page' : 'Take off the page'}</button>
              )}
            </div>
          </div>
          <p className="text-sm text-dim">{status}</p>
          {asking && (
            <Ask question={address ? 'Put it on the page now? People can read it before the email goes out.' : 'Put it on the page now, before the email goes out? The page isn\u2019t public yet.'}>
              <button type="button" onClick={put} disabled={busy} className={PRIMARY}>Put on the page</button>
              <button type="button" onClick={() => setAsking(false)} disabled={busy} className={SECONDARY}>Cancel</button>
            </Ask>
          )}
          <Note note={note} at="page" />
          {note?.bad && <Note note={note} at="copy" />}
        </div>
        {shown?.problem && <p role="alert" className="px-5 py-4 text-sm text-sig-high">{shown.problem}</p>}
        <iframe title="The issue on your web page" aria-busy={shown?.id !== issue.id} sandbox="" srcDoc={shown?.html ?? ''} className={`block h-[80vh] w-full bg-white transition-opacity motion-reduce:transition-none ${shown?.id === issue.id ? '' : 'opacity-40'}`} />
      </section>
    </div>
  )
}
