import Link from 'next/link'

const BUTTON = 'block rounded-lg border px-3 py-2 text-sm'

/** The pages inside one tab of Publish */
export function SubNav({ label, pages, current }: { label: string; pages: { href: string; label: string }[]; current: string }) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {pages.map((p) => (
          <li key={p.href}>
            <Link href={p.href} aria-current={current === p.href ? 'page' : undefined} className={`${BUTTON} ${current === p.href ? 'border-accent bg-accent-wash font-medium text-ink' : 'border-edge text-dim hover:border-accent/40 hover:text-ink'}`}>{p.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
