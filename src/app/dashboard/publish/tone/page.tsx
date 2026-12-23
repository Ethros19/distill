export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { canRewriteLatest } from '@/lib/newsletter'
import { hasRole } from '@/lib/permissions'
import { getStrategy } from '@/lib/strategy-settings'
import { Section } from '../section'
import { StrategyPanel } from './strategy-panel'

export const metadata: Metadata = { title: 'Tone | Distill' }

export default async function TonePage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [strategy, canRewrite] = await Promise.all([getStrategy(), canRewriteLatest()])

  return (
    <Section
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
      <StrategyPanel strategy={strategy} canRewrite={canRewrite} />
    </Section>
  )
}
