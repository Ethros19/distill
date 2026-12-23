export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { getLinkedInPosts } from '@/lib/linkedin-post'
import { hasRole } from '@/lib/permissions'
import { Section } from '../section'
import { LinkedInPost } from './linkedin-post'

export const metadata: Metadata = { title: 'LinkedIn | Distill' }

export default async function LinkedInPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  const linkedIn = await getLinkedInPosts(access.userId)

  return hasRole(access.role, 'contentAdmin') ? (
    <Section
      titleId="linkedin-post"
      title="LinkedIn post"
      help="Written from this week&apos;s newsletter. Distill never posts it: you copy it into LinkedIn."
    >
      <LinkedInPost {...linkedIn} asCompany />
    </Section>
  ) : (
    <Section
      titleId="linkedin-post"
      title="Your LinkedIn post"
      help="Pick a story and Distill writes a post about it for you, with an image. Change anything you like, then copy it into LinkedIn. Distill never posts it, and only you see it here."
    >
      <LinkedInPost {...linkedIn} posts={{ me: linkedIn.posts.me }} asCompany={false} />
    </Section>
  )
}
