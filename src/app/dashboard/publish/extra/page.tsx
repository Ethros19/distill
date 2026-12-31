export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { hasRole } from '@/lib/permissions'
import { startChoices } from '@/lib/signal-topics'
import { IssueNav } from '../issue-nav'
import { StartPanel } from './start-panel'
import { UnsentList } from './unsent-list'

export const metadata: Metadata = { title: 'Special issues | Distill' }

export default async function SpecialIssuesPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [rows, choices] = await Promise.all([listExtras(), startChoices()])
  const extras = unsentExtras(rows)

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={extras} current="extra" />
      <div>
        <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">Special issues</h3>
        <p className="mt-3 max-w-2xl text-sm text-dim">Send something extra on any day, such as a special on the quarter&apos;s trends. The regular issue carries on as usual, and nobody gets this one until you send it.</p>
      </div>
      <UnsentList extras={extras} />
      <StartPanel choices={choices} />
    </div>
  )
}
