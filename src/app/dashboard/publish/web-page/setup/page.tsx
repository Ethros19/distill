export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { appUrl } from '@/lib/app-url'
import { getCurrentAccess } from '@/lib/current-access'
import { getPage, photoVersion } from '@/lib/page-store'
import { hasRole } from '@/lib/permissions'
import { getEmailDesign } from '@/lib/weekly-email'
import { Section } from '../../section'
import { PageNav } from '../page-nav'
import { PageSetup } from './page-setup'

export const metadata: Metadata = { title: 'Page setup | Distill' }

export default async function PageSetupPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [page, design, photo] = await Promise.all([getPage(), getEmailDesign(), photoVersion()])

  return (
    <div className="space-y-6">
      <PageNav current="setup" />
      <Section titleId="page-title" title="Page setup" help="How your public page looks, what it says around the articles, and whether people can see it. Set it once, and change it when you need to.">
        <PageSetup settings={{ page, name: design.newsletter.name, color: design.look.color }} every={design.newsletter.every} hasPhoto={photo !== null} here={appUrl()} />
      </Section>
    </div>
  )
}
