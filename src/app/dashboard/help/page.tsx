export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { HelpArticle } from './article'
import { distillHelp } from './distill-help'

export const metadata: Metadata = { title: 'Help | Distill' }

export default async function HelpPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  return (
    <HelpArticle
      title="Know what changed, and what to do about it"
      lead="Distill reads your market and listens to your customers, then tells you once a week what matters and why."
      sections={distillHelp(access.role)}
    />
  )
}
