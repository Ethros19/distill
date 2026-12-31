export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { hasRole } from '@/lib/permissions'
import { getSent, sentProblem, type SentIssue } from '@/lib/sent-issues'
import { IssueNav } from '../../issue-nav'
import { Problem } from '../../review'
import { SentAt } from '../sent-at'
import { ScreenFrame } from '../../../components/screen-frame'

export const metadata: Metadata = { title: 'Sent newsletter | Distill' }

export default async function SentIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [{ id }, extras] = await Promise.all([params, listExtras()])
  let issue: SentIssue | null
  try {
    issue = await getSent(decodeURIComponent(id))
  } catch (error) {
    return <Problem text={sentProblem(error)} integrations={hasRole(access.role, 'accountAdmin')} />
  }
  if (!issue) notFound()

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={unsentExtras(extras)} current="sent" />
      <div>
        <h3 className="max-w-[52ch] text-balance break-words font-display text-3xl leading-[1.15] text-ink sm:text-4xl">{issue.subject}</h3>
        <p className="mt-3 max-w-2xl text-sm text-dim">{issue.special ? 'Special issue. ' : ''}{issue.at ? <>Went out <SentAt at={issue.at} time />.</> : 'Sending now.'}</p>
      </div>
      <section aria-label="The email" className="max-w-3xl overflow-hidden rounded-xl border border-edge bg-panel">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-edge px-4 py-3 text-sm">
          <p className="min-w-0 break-words text-dim">From {issue.from}</p>
          <a href={`https://resend.com/broadcasts/${encodeURIComponent(issue.id)}`} target="_blank" rel="noreferrer" className="text-accent hover:text-ink">Open in Resend</a>
        </div>
        {issue.html ? <ScreenFrame title="The email as it was sent" html={issue.html} height="h-[75vh]" /> : <p className="p-8 text-center text-sm text-dim">Open it in Resend to read it.</p>}
      </section>
    </div>
  )
}
