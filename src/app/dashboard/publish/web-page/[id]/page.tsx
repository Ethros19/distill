export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCurrentAccess } from '@/lib/current-access'
import { liveIssue, pageAddress } from '@/lib/issues'
import { getPage } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { IssueEditor } from './issue-editor'

export const metadata: Metadata = { title: 'Edit an issue | Distill' }

export default async function EditIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const { id } = await params
  const [issue, page] = await Promise.all([z.uuid().safeParse(id).success ? liveIssue(id) : null, getPage()])

  return (
    <div className="space-y-4">
      <Link href={issue ? `/dashboard/publish/web-page?issue=${id}` : '/dashboard/publish/web-page'} className="inline-block py-1 text-sm text-accent hover:text-ink">Back to Web page</Link>
      {issue ? (
        <IssueEditor id={id} issue={issue} address={page.on ? `${pageAddress(page, '')}/${issue.slug}` : null} />
      ) : (
        <p className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">This issue isn&apos;t on the page, so there is nothing to correct. Put it on the page first, then edit it.</p>
      )}
    </div>
  )
}
