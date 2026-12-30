export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { GONE, NewsletterError, getReview, getStoryPictures, getWeek, isSettled, nextHeadline, type Review } from '@/lib/newsletter'
import { pageBehind } from '@/lib/issues'
import { getPage } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { OPEN_COOKIE, parseOpen } from '../sources/lib/open-sections'
import { NewsletterReview } from './newsletter-review'
import { PageBehindNotice } from './page-behind'

export const metadata: Metadata = { title: 'Newsletter | Distill' }

async function load(): Promise<{ review: Review } | { problem: string }> {
  try {
    return { review: await getReview() }
  } catch (error) {
    if (error instanceof NewsletterError) return { problem: error.message }
    console.error('[newsletter] page failed:', error)
    return { problem: "Couldn't reach Resend. Reload the page to try again." }
  }
}

export default async function NewsletterPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [result, page, people, jar] = await Promise.all([load(), getPage(), listPeople(), cookies()])

  if ('problem' in result) {
    return (
      <div role="alert" className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">
        {result.problem}
        {hasRole(access.role, 'accountAdmin') && (
          <> <Link href="/dashboard/integrations#email" className="text-accent hover:text-ink">Open Integrations</Link></>
        )}
      </div>
    )
  }
  const [week, next] = await Promise.all([getWeek(), nextHeadline()])
  const { draft } = result.review
  // Once it has gone out, its pictures can't change
  const pictures = !draft || draft.status === 'draft' ? await getStoryPictures(draft?.html ?? null) : null
  // Without a draft there is no telling whether it was sent. After the review, which brings the page in step with a newsletter that went out
  const behind = await pageBehind(isSettled(draft?.status ?? GONE))

  return (
    <>
    <PageBehindNotice behind={behind} isPublic={page.on} />
    <NewsletterReview
      review={result.review}
      pictures={pictures}
      week={week}
      next={next}
      people={people}
      you={access.userId}
      yourEmail={access.email}
      pageAuthor={page.author}
      readersOpen={parseOpen(jar.get(OPEN_COOKIE)?.value).includes('readers')}
    />
    </>
  )
}
