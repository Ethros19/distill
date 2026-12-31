export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { GONE, getStoryPictures, getWeek, isSettled } from '@/lib/newsletter'
import { listIssues, pageBehind } from '@/lib/issues'
import { listKept, seriesToWrite } from '@/lib/kept-issues'
import { readNext } from '@/lib/next-store'
import { pointsOf } from '@/lib/topic-issue'
import { draftRun, getPage } from '@/lib/page-store'
import { inTurn, seriesOptions } from '@/lib/series'
import { pastSeries } from '@/lib/series-store'
import { getEmailDesign } from '@/lib/weekly-email'
import { listPeople } from '@/lib/people'
import { previewPost } from '@/lib/post-preview'
import { hasRole } from '@/lib/permissions'
import { OPEN_COOKIE, parseOpen } from '../sources/lib/open-sections'
import { NewsletterReview } from './newsletter-review'
import { IssueNav } from './issue-nav'
import { PageBehindNotice } from './page-behind'
import { Problem, loadReview } from './review'

export const metadata: Metadata = { title: 'Newsletter | Distill' }

export default async function NewsletterPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [result, page, people, jar] = await Promise.all([loadReview(), getPage(), listPeople(), cookies()])

  if ('problem' in result) {
    return <Problem text={result.problem} integrations={hasRole(access.role, 'accountAdmin')} />
  }
  const [week, next, kept, extras, design, past] = await Promise.all([getWeek(), readNext(), listKept(), listExtras(), getEmailDesign(), pastSeries()])
  const { every, start, format, series } = design.newsletter
  const { draft } = result.review
  // Once it has gone out, its pictures can't change
  const pictures = !draft || draft.status === 'draft' ? await getStoryPictures(draft?.html ?? null) : null
  // Without a draft there is no telling whether it was sent. After the review, which brings the page in step with a newsletter that went out
  const [issues, current] = await Promise.all([listIssues(), draftRun()])
  const due = inTurn(series, past)[0]?.id ?? null
  const [another] = await seriesToWrite(true)
  const asked = await headers()
  // Only for the preview's pictures, when Distill's own address isn't set
  const origin = `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`
  const post = await previewPost(draft ? current : week?.id, origin, isSettled(draft?.status))
  const behind = await pageBehind(isSettled(draft?.status ?? GONE))

  return (
    <div className="space-y-6 sm:space-y-8">
    <IssueNav extras={unsentExtras(extras)} current="weekly" />
    <PageBehindNotice behind={behind} isPublic={page.on} />
    <NewsletterReview
      review={result.review}
      rhythm={{ every, start }}
      series={{ all: seriesOptions(design), due, another: another?.id ?? null }}
      sends={extras.flatMap(({ label, at }) => (at ? [{ name: label, at }] : []))}
      post={post}
      pictures={pictures}
      week={week}
      last={issues.find((i) => i.id === (current ?? week?.id))?.last}
      next={next && { headline: next.issue.headline, topic: next.issue.topic, series: next.issue.series, points: pointsOf(next.issue).length }}
      kept={format === 'topic' || kept.length > 0 ? kept : null}
      people={people}
      you={access.userId}
      yourEmail={access.email}
      pageAuthor={page.author}
      readersOpen={parseOpen(jar.get(OPEN_COOKIE)?.value).includes('readers')}
    />
    </div>
  )
}
