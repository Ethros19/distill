export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { listExtras, unsentExtras } from '@/lib/extra-issues'
import { hasRole } from '@/lib/permissions'
import { listSent, sentProblem, withSubjects, type SentRow } from '@/lib/sent-issues'
import { SECONDARY } from '../act'
import { IssueNav } from '../issue-nav'
import { Problem } from '../review'
import { SentAt } from './sent-at'

export const metadata: Metadata = { title: 'Sent | Distill' }

const ON_A_PAGE = 10

export default async function SentPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  if (!hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [{ page: asked }, extras] = await Promise.all([searchParams, listExtras()])
  let all: SentRow[]
  try {
    all = await listSent()
  } catch (error) {
    return <Problem text={sentProblem(error)} integrations={hasRole(access.role, 'accountAdmin')} />
  }
  const pages = Math.max(1, Math.ceil(all.length / ON_A_PAGE))
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(asked)) || 1))
  const rows = await withSubjects(all.slice((page - 1) * ON_A_PAGE, page * ON_A_PAGE))
  const to = (n: number) => `/dashboard/publish/sent${n > 1 ? `?page=${n}` : ''}`

  return (
    <div className="space-y-6 sm:space-y-8">
      <IssueNav extras={unsentExtras(extras)} current="sent" />
      <div>
        <h3 className="font-display text-3xl leading-[1.15] text-ink sm:text-4xl">Sent</h3>
        <p className="mt-3 max-w-2xl text-sm text-dim">Every newsletter that went out, regular and special, newest first. Open one to read it as it was sent.</p>
      </div>
      {rows.length === 0 ? (
        <p className="max-w-3xl rounded-xl border border-edge bg-panel p-5 text-sm text-dim">Nothing has gone out yet.</p>
      ) : (
        <ul className="max-w-3xl divide-y divide-edge rounded-xl border border-edge bg-panel">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={r.only ? `/dashboard/publish/extra/${r.only}` : `/dashboard/publish/sent/${encodeURIComponent(r.id)}`} className="group flex items-baseline justify-between gap-4 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium text-ink group-hover:text-accent">{r.subject}</span>
                  {r.special && <span className="block text-dim">Special issue</span>}
                </span>
                <span className="shrink-0 text-dim"><SentAt at={r.at} /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Pages of sent newsletters" className="flex max-w-3xl items-center gap-3 text-sm">
          {page > 1 && <Link href={to(page - 1)} className={SECONDARY}>Newer</Link>}
          {page < pages && <Link href={to(page + 1)} className={SECONDARY}>Older</Link>}
          <span className="text-dim">Page {page} of {pages}</span>
        </nav>
      )}
    </div>
  )
}
