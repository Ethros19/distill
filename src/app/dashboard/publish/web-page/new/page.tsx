export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { seriesToWrite } from '@/lib/article-rounds'
import { getCurrentAccess } from '@/lib/current-access'
import { topicIdeas } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { hasRole } from '@/lib/permissions'
import { seriesOptions } from '@/lib/series'
import { startChoices } from '@/lib/signal-topics'
import { getEmailDesign } from '@/lib/weekly-email'
import { StartPanel } from '../start-panel'

export const metadata: Metadata = { title: 'New article | Distill' }

export default async function NewArticlePage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  await moveOldIssues()
  const [choices, ideas, [due], design] = await Promise.all([startChoices(), topicIdeas(), seriesToWrite(), getEmailDesign()])

  return (
    <div className="space-y-6">
      <Link href="/dashboard/publish/web-page" className="inline-block py-1 text-sm text-accent hover:text-ink">Back to Articles</Link>
      <div>
        <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">New article</h3>
        <p className="mt-3 max-w-2xl text-sm text-dim">It starts as a draft. Publish it on your web page when you are happy with it, with or without a newsletter.</p>
      </div>
      <StartPanel choices={choices} ideas={ideas} series={seriesOptions(design)} due={due?.id ?? null} />
    </div>
  )
}
