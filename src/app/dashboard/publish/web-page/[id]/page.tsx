export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { leadArticle } from '@/lib/article-store'
import { listArticles, viewArticle } from '@/lib/articles'
import { getCurrentAccess } from '@/lib/current-access'
import { postsPerIssue } from '@/lib/email-design'
import { changedOnPage, listIssues, pageAddress } from '@/lib/issues'
import { isSettled, syncPage, topicIdeas } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { draftRun, getPage } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { editablePage, previewPage } from '@/lib/post-preview'
import { seriesOptions } from '@/lib/series'
import { startChoices } from '@/lib/signal-topics'
import { getEmailDesign } from '@/lib/weekly-email'
import { PageBehindNotice } from '../../page-behind'
import { ArticleReview } from './article-review'
import { IssueView } from './issue-view'

export const metadata: Metadata = { title: 'Article | Distill' }

export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  await moveOldIssues()
  // First, because one that went out from Resend belongs on the page. Undefined when Resend can't say.
  const status = await syncPage().catch(() => undefined)
  const email = (await listArticles()).find((a) => a.id === id)
  const [article, issues, page, lead, asked] = await Promise.all([viewArticle(id), listIssues(), getPage(), leadArticle(), headers()])
  const row = issues.find((i) => i.id === id)
  if (!article && !row) notFound()
  // Only for the pictures, when Distill's own address isn't set
  const origin = `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`
  const address = page.on ? pageAddress(page, '') : null
  const back = <Link href="/dashboard/publish/web-page" className="inline-block py-1 text-sm text-accent hover:text-ink">Back to Articles</Link>

  if (!article || article.out) {
    // A survey of the news that is still to be sent publishes with its email
    const waiting = !article && id === (await draftRun()) && !isSettled(status)
    return (
      <div className="space-y-4">
        {back}
        {row ? <IssueView issue={row} html={await previewPage(id, origin)} email={email && email.state !== 'draft' ? { state: email.state, at: email.at } : null} waiting={waiting} address={address} /> : <p className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">This article has no headline or story.</p>}
      </div>
    )
  }
  const [html, [behind], people, design, ideas, choices] = await Promise.all([editablePage(id, origin), row?.state === 'live' ? changedOnPage([id]) : [], listPeople(), getEmailDesign(), topicIdeas(), startChoices()])
  return (
    <div className="space-y-4">
      {back}
      <PageBehindNotice behind={behind ?? null} isPublic={page.on} />
      <ArticleReview
        article={article}
        row={row}
        html={html}
        address={address}
        leads={lead?.id === id}
        series={seriesOptions(design)}
        posts={postsPerIssue(design.newsletter)}
        choices={choices}
        ideas={ideas}
        people={people}
        you={access.userId}
        pageAuthor={page.author}
      />
    </div>
  )
}
