export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { getLinkedInPosts } from '@/lib/linkedin-post'
import { NewsletterError, getReview, type Review } from '@/lib/newsletter'
import { hasRole } from '@/lib/permissions'
import { getStrategy } from '@/lib/strategy-settings'
import { LinkedInPost } from './linkedin-post'
import { NewsletterReview } from './newsletter-review'
import { StrategyPanel } from './strategy-panel'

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
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard')
  const isAccountAdmin = hasRole(access.role, 'accountAdmin')
  const [result, linkedIn, strategy] = await Promise.all([load(), getLinkedInPosts(access.userId), getStrategy()])
  const draft = 'review' in result ? result.review.draft : null

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Newsletter</h2>
        <p className="mt-1 text-sm text-dim">
          Distill writes a draft each week. Nobody gets it until someone here sends it.{' '}
          <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Change how it looks</Link>
          {' '}or <a href="#tone" className="text-accent hover:text-ink">how it sounds</a>.
        </p>
      </div>
      {'review' in result ? (
        <NewsletterReview review={result.review} />
      ) : (
        <div role="alert" className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">
          {result.problem}
          {isAccountAdmin && (
            <> <Link href="/dashboard/integrations#email" className="text-accent hover:text-ink">Open Integrations</Link></>
          )}
        </div>
      )}
      <LinkedInPost {...linkedIn} />
      <StrategyPanel strategy={strategy} canRewrite={linkedIn.synthesisId !== null && (!draft || draft.status === 'draft')} />
    </div>
  )
}
