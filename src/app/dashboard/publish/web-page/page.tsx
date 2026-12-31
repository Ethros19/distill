export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras } from '@/lib/extra-issues'
import { changedOnPage, listIssues, newestIssue, pageAddress, pageBehind } from '@/lib/issues'
import { isSettled, syncPage } from '@/lib/newsletter'
import { NEXT_ID } from '@/lib/next-id'
import { draftRun, getPage } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { PageBehindNotice } from '../page-behind'
import { IssueView } from './issue-view'
import { PageNav } from './page-nav'

export const metadata: Metadata = { title: 'Web page | Distill' }

export default async function WebPagePage({ searchParams }: { searchParams: Promise<{ issue?: string }> }) {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  // First, because an issue that went out from Resend belongs on the page. Without Resend there is none.
  const status = await syncPage().catch((error) => {
    console.error('[news] not checked against Resend:', error instanceof Error ? error.message : error)
    return undefined
  })
  const extras = await listExtras()
  // When Resend can't say, it may have gone out, so only what is certain is reported
  const [{ issue: asked }, page, all, draft, specials, behind] = await Promise.all([searchParams, getPage(), listIssues(), draftRun(), changedOnPage(extras.filter((e) => e.state === 'draft').map((e) => e.id)), pageBehind(status === undefined || isSettled(status))])
  const issues = all.filter((i) => !i.deleted)
  // Also when Resend can't say, because asking once too often does no harm
  const unsent = [{ id: NEXT_ID, href: '/dashboard/publish/next' }, ...(draft && !isSettled(status) ? [{ id: draft, href: '/dashboard/publish' }] : []), ...extras.filter((e) => e.state === 'draft').map(({ id }) => ({ id, href: `/dashboard/publish/extra/${id}` }))]

  return (
    <div className="space-y-6">
      <PageNav current="issue" />
      <PageBehindNotice behind={behind} isPublic={page.on} />
      {specials.map(({ id, headline }) => <PageBehindNotice key={id} special={id} behind={{ headline, changed: true, onPage: true, extra: [] }} isPublic={page.on} />)}
      <IssueView
        issues={issues}
        first={(issues.find((i) => i.id === asked) ?? newestIssue(issues, draft))?.id ?? null}
        unsent={Object.fromEntries(unsent.map(({ id, href }) => [id, href]))}
        unwritten={draft !== null && !all.some((i) => i.id === draft)}
        address={page.on ? pageAddress(page, '') : null}
      />
    </div>
  )
}
