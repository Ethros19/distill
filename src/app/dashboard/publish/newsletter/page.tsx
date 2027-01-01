export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { allArticles, isWritten } from '@/lib/article-store'
import { listArticles, viewLead } from '@/lib/articles'
import { getCurrentAccess } from '@/lib/current-access'
import { changedOnPage, listIssues } from '@/lib/issues'
import { getStoryPictures, getWeek, isSettled } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { draftRun, getPage } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { previewPost } from '@/lib/post-preview'
import { seriesOptions } from '@/lib/series'
import { getEmailBrand, getEmailDesign } from '@/lib/weekly-email'
import { OPEN_COOKIE, parseOpen } from '../../sources/lib/open-sections'
import { PageBehindNotice } from '../page-behind'
import { Problem, loadReview } from '../review'
import { EmailReview } from './email-review'
import type { Candidate } from './lead-picker'
import { NewsletterNav } from './newsletter-nav'
import { SurveyReview } from './survey-review'

export const metadata: Metadata = { title: 'Newsletter | Distill' }

export default async function NewsletterPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  await moveOldIssues()
  const [result, page, people, jar, asked] = await Promise.all([loadReview(), getPage(), listPeople(), cookies(), headers()])
  if ('problem' in result) {
    return <Problem text={result.problem} integrations={hasRole(access.role, 'accountAdmin')} />
  }
  const { review } = result
  // Only for the preview's pictures, when Distill's own address isn't set
  const origin = `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`
  const [lead, week, emails, design, brand] = [await viewLead(review.listId), await getWeek(), await listArticles(), await getEmailDesign(), await getEmailBrand(origin)]
  // After those, which bring the page in step with an email that went out
  const [issues, articles] = await Promise.all([listIssues(), allArticles()])
  const known = new Map(issues.map((i) => [i.id, i]))
  const candidates: Candidate[] = articles.filter((a) => isWritten(a.issue)).map((a) => {
    const row = known.get(a.id)
    const email = emails.find((e) => e.id === a.id)
    return { id: a.id, headline: a.issue!.headline, series: a.issue!.series, published: row?.state === 'live' ? row.date : null, written: a.createdAt, emailed: email && email.state !== 'draft' ? { state: email.state, at: email.at } : null }
  })
  const sends = emails.flatMap(({ label, headline, at }) => (at ? [{ name: label ?? headline, at }] : []))
  const { every, start } = design.newsletter
  const rhythm = { every, start }
  const waiting = review.draft?.status === 'draft'
  // A newer survey takes the place of an article that has gone out
  const survey = lead ? lead.out && week?.format === 'survey' && waiting : week ? week.format === 'survey' : review.draft !== null
  const shared = { review, rhythm, sends, articles: candidates, series: seriesOptions(design), yourEmail: access.email, readersOpen: parseOpen(jar.get(OPEN_COOKIE)?.value).includes('readers') }

  const current = survey ? (review.draft ? await draftRun() : week?.id) ?? null : lead?.id ?? null
  const row = current ? known.get(current) : undefined
  const settled = survey ? isSettled(review.draft?.status) : lead?.out ?? false
  const post = await previewPost(current, origin, settled)
  const behind = current && row?.state === 'live' && !settled ? await changedOnPage([current]) : []

  return (
    <div className="space-y-6 sm:space-y-8">
      <NewsletterNav current="next" />
      <PageBehindNotice behind={behind[0] ?? null} isPublic={page.on} />
      {survey ? (
        <SurveyReview
          {...shared}
          post={post}
          // Once it has gone out, its pictures can't change
          pictures={!review.draft || waiting ? await getStoryPictures(review.draft?.html ?? null) : null}
          week={week}
          last={row?.last}
          people={people}
          you={access.userId}
          pageAuthor={page.author}
        />
      ) : (
        <EmailReview {...shared} lead={lead} published={row?.state === 'live' && page.on} off={Boolean(row?.removed)} post={post} survey={week !== null} name={design.newsletter.name || brand.companyName || 'your newsletter'} />
      )}
    </div>
  )
}
