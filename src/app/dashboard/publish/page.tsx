export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getCurrentAccess } from '@/lib/current-access'
import { appUrl } from '@/lib/app-url'
import { listIssues } from '@/lib/issues'
import { getLinkedInPosts } from '@/lib/linkedin-post'
import { NewsletterError, getReview, getStoryPictures, type Review } from '@/lib/newsletter'
import { getPage, photoVersion } from '@/lib/page-store'
import { listPeople } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { getStrategy } from '@/lib/strategy-settings'
import { getEmailDesign } from '@/lib/weekly-email'
import { LinkedInPost } from './linkedin-post'
import { NewsletterReview } from './newsletter-review'
import { StrategyPanel } from './strategy-panel'
import { WebPage } from './web-page'

export const metadata: Metadata = { title: 'Publish | Distill' }

function Section({ id, title, titleId, help, helpId, children }: { id: string; title: string; titleId: string; help: ReactNode; helpId?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={titleId} className="scroll-mt-28 space-y-4">
      <div>
        <h3 id={titleId} className="text-lg font-medium text-ink">{title}</h3>
        <p id={helpId} className="mt-0.5 max-w-3xl text-sm text-dim">{help}</p>
      </div>
      {children}
    </section>
  )
}

async function load(): Promise<{ review: Review } | { problem: string }> {
  try {
    return { review: await getReview() }
  } catch (error) {
    if (error instanceof NewsletterError) return { problem: error.message }
    console.error('[newsletter] page failed:', error)
    return { problem: "Couldn't reach Resend. Reload the page to try again." }
  }
}

export default async function PublishPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  // Everyone can post as themselves. The rest, which speaks for the company, is for admins.
  if (!hasRole(access.role, 'contentAdmin')) {
    const linkedIn = await getLinkedInPosts(access.userId)
    return (
      <div className="space-y-10">
        <div>
          <h2 className="font-display text-xl text-ink">Publish</h2>
          <p className="mt-1 text-sm text-dim">Share the week&apos;s news with your own network.</p>
        </div>
        <Section
          id="linkedin"
          titleId="linkedin-post"
          title="Your LinkedIn post"
          help="Pick a story and Distill writes a post about it for you, with an image. Change anything you like, then copy it into LinkedIn. Distill never posts it, and only you see it here."
        >
          <LinkedInPost {...linkedIn} posts={{ me: linkedIn.posts.me }} asCompany={false} />
        </Section>
      </div>
    )
  }
  const isAccountAdmin = hasRole(access.role, 'accountAdmin')
  const [result, linkedIn, strategy] = await Promise.all([load(), getLinkedInPosts(access.userId), getStrategy()])
  const draft = 'review' in result ? result.review.draft : null
  // Once it has gone out, its pictures can't change
  const pictures = !draft || draft.status === 'draft' ? await getStoryPictures(draft?.html ?? null) : null
  // After load(), which can put an issue that went out from Resend on the page
  const [page, design, issues, photo, people] = await Promise.all([getPage(), getEmailDesign(), listIssues(), photoVersion(), listPeople()])

  return (
    <div className="space-y-10">
      <div>
        <h2 className="font-display text-xl text-ink">Publish</h2>
        <p className="mt-1 text-sm text-dim">Turn the week&apos;s news into something for people outside your company. Nothing goes out until you send it.</p>
      </div>

      <Section
        id="newsletter"
        titleId="newsletter-title"
        title="Newsletter"
        help={
          <>
            Distill writes a draft each week.{' '}
            <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Change how it looks</Link>
            {' '}or <a href="#tone" className="text-accent hover:text-ink">how it sounds</a>.
          </>
        }
      >
        {'review' in result ? (
          <NewsletterReview review={result.review} pictures={pictures} people={people} you={access.userId} pageAuthor={page.author} />
        ) : (
          <div role="alert" className="rounded-xl border border-edge bg-panel p-5 text-sm text-ink">
            {result.problem}
            {isAccountAdmin && (
              <> <Link href="/dashboard/integrations#email" className="text-accent hover:text-ink">Open Integrations</Link></>
            )}
          </div>
        )}
      </Section>

      <Section
        id="page"
        titleId="page-title"
        title="Web page"
        help="A public page where people can read past issues and sign up. An issue goes on it when you send it, and never before."
      >
        <WebPage settings={{ page, name: design.newsletter.name, color: design.look.color }} issues={issues} hasPhoto={photo !== null} here={appUrl()} />
      </Section>

      <Section
        id="linkedin"
        titleId="linkedin-post"
        title="LinkedIn post"
        help="Written from this week&apos;s newsletter. Distill never posts it: you copy it into LinkedIn."
      >
        <LinkedInPost {...linkedIn} asCompany />
      </Section>

      <Section
        id="tone"
        titleId="strategy-label"
        title="Tone and communication strategy"
        helpId="strategy-help"
        help={
          <>
            Used for the newsletter and LinkedIn posts only. The Distillation, radar and chat don&apos;t use it, so it can&apos;t colour what they tell you. Preferred words and spelling are in{' '}
            <Link href="/dashboard/settings#wording" className="text-accent hover:text-ink">Settings</Link>.
          </>
        }
      >
        <StrategyPanel strategy={strategy} canRewrite={linkedIn.synthesisId !== null && (!draft || draft.status === 'draft')} />
      </Section>
    </div>
  )
}
