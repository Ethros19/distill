export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { listIssues } from '@/lib/issues'
import { NEXT_ID } from '@/lib/next-id'
import { viewNext } from '@/lib/next-issue'
import { getPage } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { dayLabel, nextIssue } from '@/lib/send-time'
import { seriesOptions } from '@/lib/series'
import { getEmailDesign } from '@/lib/weekly-email'
import { IssueNav } from '../issue-nav'
import { NextReview } from './next-review'

export const metadata: Metadata = { title: 'Next issue | Distill' }

export default async function NextIssuePage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const asked = await headers()
  // Only for the preview's pictures, when Distill's own address isn't set
  const origin = `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`
  const [next, extras, page, people, issues, design] = await Promise.all([viewNext(origin), listExtras(), getPage(), listPeople(), listIssues(), getEmailDesign()])
  // Its week put it in the draft, or someone took it out
  if (!next) redirect('/dashboard/publish')

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={unsentExtras(extras)} current="weekly" />
      <NextReview next={next} series={seriesOptions(design)} on={dayLabel(nextIssue(new Date(), design.newsletter))} last={issues.find((i) => i.id === NEXT_ID)?.last} people={people} you={access.userId} pageAuthor={page.author} />
    </div>
  )
}
