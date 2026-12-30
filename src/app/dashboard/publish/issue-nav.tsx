import Link from 'next/link'
import type { ExtraRow } from '@/lib/extra-issues'

const STATE = { draft: 'Draft', scheduled: 'Scheduled', sent: 'Sent' }

/** The weekly issue and any beside it. current: the id of the one that is open, or 'weekly' or 'new'. */
export function IssueNav({ extras, current }: { extras: ExtraRow[]; current: string }) {
  const item = (id: string, href: string, label: string, state?: string) => (
    <li key={id} className="max-w-full">
      <Link href={href} aria-current={current === id ? 'page' : undefined} className={`flex items-baseline gap-2 rounded-lg border px-3 py-2 text-sm ${current === id ? 'border-accent bg-accent-wash font-medium text-ink' : 'border-edge text-dim hover:border-accent/40 hover:text-ink'}`}>
        <span className="truncate">{label}</span>
        {state && <span className="shrink-0 text-xs font-normal text-muted">{state}</span>}
      </Link>
    </li>
  )
  return (
    <nav aria-label="Issues" className="flex flex-wrap items-center justify-between gap-3">
      <ul className="flex min-w-0 flex-wrap gap-2">
        {item('weekly', '/dashboard/publish', 'Weekly issue')}
        {extras.map((e) => item(e.id, `/dashboard/publish/extra/${e.id}`, e.label, STATE[e.state]))}
      </ul>
      {current !== 'new' && <Link href="/dashboard/publish/extra/new" className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent">New issue</Link>}
    </nav>
  )
}
