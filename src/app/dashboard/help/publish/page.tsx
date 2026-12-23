export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { HelpArticle } from '../article'
import { publishHelp } from '../publish-help'

export const metadata: Metadata = { title: 'Publish help | Distill' }

export default async function PublishHelpPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  return (
    <HelpArticle
      title="One story, told in three places"
      lead="Publish turns the week’s market news into something for people outside your company."
      sections={publishHelp(access.role)}
    />
  )
}
