export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { hasRole } from '@/lib/permissions'
import { startChoices } from '@/lib/signal-topics'
import { IssueNav } from '../issue-nav'
import { StartPanel } from './start-panel'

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
        <p className="mt-3 max-w-2xl text-sm text-dim">Send something extra on any day, such as a special on the quarter&apos;s trends. The weekly issue carries on as usual, and nobody gets this one until you send it.</p>
      </div>
      {extras.length > 0 && (
        <section aria-labelledby="yours-title" className="max-w-3xl space-y-3">
          <h4 id="yours-title" className="text-sm font-medium text-ink">{extras.some((e) => e.state === 'scheduled') ? 'Drafts and scheduled' : 'Drafts'}</h4>
          <ul className="divide-y divide-edge rounded-xl border border-edge bg-panel">
            {extras.map((e) => (
              <li key={e.id}>
                <Link href={`/dashboard/publish/extra/${e.id}`} className="group flex items-baseline justify-between gap-4 px-5 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink group-hover:text-accent">{e.label}</span>
                    {e.headline && <span className="block truncate text-dim">{e.headline}</span>}
                  </span>
                  {e.state === 'scheduled' && <span className="shrink-0 text-dim">Scheduled</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <StartPanel choices={choices} />
    </div>
  )
}
