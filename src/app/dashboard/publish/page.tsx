export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { GONE, getStoryPictures, getWeek, isSettled } from '@/lib/newsletter'
import { listIssues, pageBehind } from '@/lib/issues'
import { listKept } from '@/lib/kept-issues'
import { readNext } from '@/lib/next-store'
import { pointsOf } from '@/lib/topic-issue'
import { draftRun, getPage } from '@/lib/page-store'
import { getEmailDesign } from '@/lib/weekly-email'
import { listPeople } from '@/lib/people'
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
  const [week, next, kept, extras, { newsletter: { every, start, format } }] = await Promise.all([getWeek(), readNext(), listKept(), listExtras(), getEmailDesign()])
  const { draft } = result.review
  // Once it has gone out, its pictures can't change
  const pictures = !draft || draft.status === 'draft' ? await getStoryPictures(draft?.html ?? null) : null
  // Without a draft there is no telling whether it was sent. After the review, which brings the page in step with a newsletter that went out
  const [issues, current] = await Promise.all([listIssues(), draftRun()])
  const behind = await pageBehind(isSettled(draft?.status ?? GONE))

  return (
    <div className="space-y-6 sm:space-y-8">
    <IssueNav extras={unsentExtras(extras)} current="weekly" />
    <PageBehindNotice behind={behind} isPublic={page.on} />
    <NewsletterReview
      review={result.review}
      rhythm={{ every, start }}
      sends={extras.flatMap(({ label, at }) => (at ? [{ name: label, at }] : []))}
      pictures={pictures}
      week={week}
      last={issues.find((i) => i.id === (current ?? week?.id))?.last}
      next={next && { headline: next.issue.headline, topic: next.issue.topic, points: pointsOf(next.issue).length }}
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
