export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras, viewExtra } from '@/lib/extra-issues'
import { changedOnPage, listIssues } from '@/lib/issues'
import { getPage } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { previewPost } from '@/lib/post-preview'
import { seriesOptions } from '@/lib/series'
import { getEmailDesign } from '@/lib/weekly-email'
import { noChoices, startChoices } from '@/lib/signal-topics'
import { IssueNav } from '../../issue-nav'
import { PageBehindNotice } from '../../page-behind'
import { Problem, loadReview } from '../../review'
import { ExtraReview } from '../extra-review'

export const metadata: Metadata = { title: 'Special issue | Distill' }

export default async function ExtraIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const result = await loadReview()
  if ('problem' in result) return <Problem text={result.problem} integrations={hasRole(access.role, 'accountAdmin')} />
  const { review } = result
  const [extra, rows, page, people, design] = await Promise.all([viewExtra(id, review.listId), listExtras(), getPage(), listPeople(), getEmailDesign()])
  if (!extra) notFound()
  const [stale] = extra.out ? [] : await changedOnPage([id])
  const last = (await listIssues()).find((i) => i.id === id)?.last
  const choices = extra.out ? noChoices() : await startChoices()
  const asked = await headers()
  // Only for the preview's pictures, when Distill's own address isn't set
  const post = await previewPost(extra.written ? id : null, `${asked.get('x-forwarded-proto') ?? 'http'}://${asked.get('host')}`, extra.out)
  const weekly = review.draft?.scheduledAt ?? review.draft?.sentAt ?? null
  const others = rows.flatMap((r) => (r.id !== id && r.at ? [{ name: r.label, at: r.at }] : []))

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={unsentExtras(rows)} current={rows.find((r) => r.id === id)?.state === 'sent' ? 'sent' : 'extra'} />
      <PageBehindNotice special={id} behind={stale ? { headline: stale.headline, changed: true, onPage: true, extra: [] } : null} isPublic={page.on} />
      <ExtraReview
        extra={extra}
        post={post}
        series={seriesOptions(design)}
        rhythm={design.newsletter}
        last={last}
        choices={choices}
        readers={review.readers.filter((r) => !r.unsubscribed).length}
        sends={[...others, ...(weekly ? [{ name: 'Your regular issue', at: weekly }] : [])]}
        weekly={weekly}
        people={people}
        you={access.userId}
        yourEmail={access.email}
        pageAuthor={page.author}
      />
    </div>
  )
}
