export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { getLinkedInPosts } from '@/lib/linkedin-post'
import { hasRole } from '@/lib/permissions'
import { Section } from '../section'
import { LinkedInPlan } from './linkedin-post'

export const metadata: Metadata = { title: 'LinkedIn | Distill' }

export default async function LinkedInPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  const linkedIn = await getLinkedInPosts(access.userId)

  return hasRole(access.role, 'contentAdmin') ? (
    <Section
      titleId="linkedin-post"
      title="LinkedIn posts"
      help="Written from the article that leads your newsletter, or the newest you published. There is one for each day you post until the next, or as many as Publish settings say. When your web page is on, each leads readers to the blog post. Distill never posts them: you copy each into LinkedIn."
    >
      <LinkedInPlan key={linkedIn.synthesisId} {...linkedIn} asCompany />
    </Section>
  ) : (
    <Section
      titleId="linkedin-post"
      title="Your LinkedIn posts"
      help="Pick a day and a story, and Distill writes a post about it for you, with an image. Change anything you like, then copy it into LinkedIn. Distill never posts it, and only you see it here."
    >
      <LinkedInPlan key={linkedIn.synthesisId} {...linkedIn} plan={linkedIn.plan.map(({ posts, ...rest }) => ({ ...rest, posts: { me: posts.me } }))} asCompany={false} />
    </Section>
  )
}
