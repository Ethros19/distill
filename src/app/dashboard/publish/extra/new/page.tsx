export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { currentExtras, listExtras } from '@/lib/extra-issues'
import { hasRole } from '@/lib/permissions'
import { IssueNav } from '../../issue-nav'
import { StartPanel } from '../start-panel'

export const metadata: Metadata = { title: 'New issue | Distill' }

export default async function NewIssuePage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={currentExtras(await listExtras())} current="new" />
      <div>
        <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">New issue</h3>
        <p className="mt-3 max-w-2xl text-sm text-dim">Send something extra on any day, such as a special on the quarter&apos;s trends. The weekly issue carries on as usual, and nobody gets this one until you send it.</p>
      </div>
      <StartPanel />
    </div>
  )
}
