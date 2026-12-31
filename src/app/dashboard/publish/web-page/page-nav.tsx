import Link from 'next/link'

const VIEWS = [
  { id: 'issue', href: '/dashboard/publish/web-page', label: 'Issue' },
  { id: 'setup', href: '/dashboard/publish/web-page/setup', label: 'Page setup' },
] as const

/** The issue on the page, which changes every week, and the page around it, which rarely does */
export function PageNav({ current }: { current: (typeof VIEWS)[number]['id'] }) {
  return (
    <nav aria-label="Web page">
      <ul className="flex flex-wrap gap-2">
        {VIEWS.map(({ id, href, label }) => (
          <li key={id}>
            <Link href={href} aria-current={current === id ? 'page' : undefined} className={`block rounded-lg border px-3 py-2 text-sm ${current === id ? 'border-accent bg-accent-wash font-medium text-ink' : 'border-edge text-dim hover:border-accent/40 hover:text-ink'}`}>{label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
