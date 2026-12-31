import Link from 'next/link'
import type { ExtraRow } from '@/lib/extra-issues'

/** The regular issue, the special ones beside it, and everything that went out. extras: the special ones still to go out. */
export function IssueNav({ extras, current }: { extras: ExtraRow[]; current: 'weekly' | 'extra' | 'sent' }) {
  const count = (state: ExtraRow['state'], one: string, more: string) => {
    const n = extras.filter((e) => e.state === state).length
    return n > 0 ? [`${n} ${n === 1 ? one : more}`] : []
  }
  const item = (id: typeof current, href: string, label: string, note?: string) => (
    <li>
      <Link href={href} aria-current={current === id ? 'page' : undefined} className={`flex items-baseline gap-2 rounded-lg border px-3 py-2 text-sm ${current === id ? 'border-accent bg-accent-wash font-medium text-ink' : 'border-edge text-dim hover:border-accent/40 hover:text-ink'}`}>
        {label}
        {note && <span className="text-xs font-normal text-muted">{note}</span>}
      </Link>
    </li>
  )
  return (
    <nav aria-label="Issues">
      <ul className="flex flex-wrap gap-2">
        {item('weekly', '/dashboard/publish', 'Regular issue')}
        {item('extra', '/dashboard/publish/extra', 'Special issues', [...count('draft', 'draft', 'drafts'), ...count('scheduled', 'scheduled', 'scheduled')].join(', '))}
        {item('sent', '/dashboard/publish/sent', 'Sent')}
      </ul>
    </nav>
  )
}
