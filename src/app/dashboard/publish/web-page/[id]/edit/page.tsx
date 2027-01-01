export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCurrentAccess } from '@/lib/current-access'
import { viewArticle } from '@/lib/articles'
import { liveIssue, pageAddress } from '@/lib/issues'
import { getPage } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { editablePage } from '@/lib/post-preview'
import { IssueEditor } from './issue-editor'

export const metadata: Metadata = { title: 'Edit an issue | Distill' }

export default async function EditIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const { id } = await params
  // Until its email goes out, an article's own words change, and the page follows them
  if (z.uuid().safeParse(id).success && (await viewArticle(id))?.out === false) redirect(`/dashboard/publish/web-page/${id}`)
  const [issue, page, asked] = await Promise.all([z.uuid().safeParse(id).success ? liveIssue(id) : null, getPage(), headers()])
  const html = issue?.topic ? await editablePage(id, `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`) : ''

  return (
    <div className="space-y-4">
      <Link href={issue ? `/dashboard/publish/web-page/${id}` : '/dashboard/publish/web-page'} className="inline-block py-1 text-sm text-accent hover:text-ink">Back</Link>
      {issue ? (
        <IssueEditor id={id} issue={issue} html={html} author={page.author} address={page.on ? `${pageAddress(page, '')}/${issue.slug}` : null} />
      ) : (
        <p className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">This issue isn&apos;t published, so there is nothing to correct. Publish it first, then edit it.</p>
      )}
    </div>
  )
}
