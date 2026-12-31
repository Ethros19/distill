export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { viewKept } from '@/lib/kept-issues'
import { getWeek } from '@/lib/newsletter'
import { hasRole } from '@/lib/permissions'
import { IssueNav } from '../../issue-nav'
import { KeptView } from './kept-view'

export const metadata: Metadata = { title: 'Issue to choose | Distill' }

export default async function KeptIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [{ id }, asked] = [await params, await headers()]
  // Only for the preview's pictures, when Distill's own address isn't set
  const origin = `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`
  // Resend not answering is no reason to hide what was written
  const [view, extras, week] = await Promise.all([viewKept(id, origin), listExtras(), getWeek().catch(() => null)])
  // Someone used or deleted it
  if (!view) redirect('/dashboard/publish')

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={unsentExtras(extras)} current="weekly" />
      <KeptView id={id} subject={view.subject} topic={view.issue.topic} post={view.post} html={view.html} place={week ? 'draft' : 'next'} survey={week !== null && week.format !== 'topic'} />
    </div>
  )
}
