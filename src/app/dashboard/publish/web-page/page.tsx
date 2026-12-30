export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { appUrl } from '@/lib/app-url'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras } from '@/lib/extra-issues'
import { listIssues, pageBehind } from '@/lib/issues'
import { isSettled, syncPage } from '@/lib/newsletter'
import { getPage, photoVersion } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { getEmailDesign } from '@/lib/weekly-email'
import { Section } from '../section'
import { PageBehindNotice } from '../page-behind'
import { WebPage } from './web-page'

export const metadata: Metadata = { title: 'Web page | Distill' }

export default async function WebPagePage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  // First, because an issue that went out from Resend belongs on the page. Without Resend there is none.
  const status = await syncPage().catch((error) => {
    console.error('[news] not checked against Resend:', error instanceof Error ? error.message : error)
    return undefined
  })
  await listExtras()
  // When Resend can't say, it may have gone out, so only what is certain is reported
  const [page, design, issues, photo, behind] = await Promise.all([getPage(), getEmailDesign(), listIssues(), photoVersion(), pageBehind(status === undefined || isSettled(status))])

  return (
    <Section
      titleId="page-title"
      title="Web page"
      help="A public page where people can read past issues and sign up. An issue goes on it when you send it, and never before."
    >
      <PageBehindNotice behind={behind} isPublic={page.on} />
      <WebPage settings={{ page, name: design.newsletter.name, color: design.look.color }} issues={issues} hasPhoto={photo !== null} here={appUrl()} />
    </Section>
  )
}
