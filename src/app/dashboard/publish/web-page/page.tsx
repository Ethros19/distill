export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { allArticles, leadArticle } from '@/lib/article-store'
import { beingWritten } from '@/lib/writing-lock'
import { roundStart } from '@/lib/article-rounds'
import { listArticles } from '@/lib/articles'
import { getCurrentAccess } from '@/lib/current-access'
import { changedOnPage, listIssues, pageAddress } from '@/lib/issues'
import { syncPage } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { getPage } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { seriesOptions } from '@/lib/series'
import { getEmailDesign } from '@/lib/weekly-email'
import { PageBehindNotice } from '../page-behind'
import { ArticleList, type ListRow } from './article-list'
import { PageNav } from './page-nav'

export const metadata: Metadata = { title: 'Web page | Distill' }

export default async function WebPagePage({ searchParams }: { searchParams: Promise<{ issue?: string }> }) {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  // Until January 2027 one was opened this way
  const { issue: asked } = await searchParams
  if (asked && /^[0-9a-f-]{36}$/.test(asked)) redirect(`/dashboard/publish/web-page/${asked}`)
  await moveOldIssues()
  // First, because one that went out from Resend belongs on the page. Without Resend there is none.
  await syncPage().catch((error) => console.error('[news] not checked against Resend:', error instanceof Error ? error.message : error))
  const emails = await listArticles()
  const [page, issues, articles, lead, round, writing, design] = await Promise.all([getPage(), listIssues(), allArticles(), leadArticle(), roundStart(), beingWritten(), getEmailDesign()])
  const behind = await changedOnPage(emails.filter((e) => e.state === 'draft' && issues.some((i) => i.id === e.id && i.state === 'live')).map((e) => e.id))
  const known = new Map(issues.map((i) => [i.id, i]))
  const rows: ListRow[] = [
    ...articles.map((a): ListRow => {
      const { state: email, at } = emails.find((e) => e.id === a.id) ?? { state: 'draft' as const, at: null }
      const { deleted, ...row } = known.get(a.id) ?? { id: a.id, headline: '', date: a.createdAt, state: 'off' as const, deleted: undefined }
      return { ...row, article: true, hidden: deleted, email: email === 'draft' ? null : { state: email, at }, leads: a.id === lead?.id && email === 'draft', fresh: round !== '' && a.round === round }
    }),
    ...issues.filter((i) => !i.article).map(({ deleted, ...i }): ListRow => ({ ...i, hidden: deleted, email: null, leads: false, fresh: false })),
  ].filter((r) => !r.hidden)

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageNav current="articles" />
      {behind.map((b) => <PageBehindNotice key={b.id} behind={b} isPublic={page.on} />)}
      <ArticleList rows={rows.sort((a, b) => b.date.localeCompare(a.date))} series={seriesOptions(design)} writing={writing} address={page.on ? pageAddress(page, '') : null} />
    </div>
  )
}
