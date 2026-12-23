import type { Post } from '@/lib/linkedin-post'

/** LinkedIn only makes a tag when a person picks it from its list, so this says who to pick */
export function WhoToTag({ tags, text }: { tags: NonNullable<Post['tags']>; text: string }) {
  const said = text.toLowerCase()
  const named = (name: string) => said.includes(name.toLowerCase())
  const inOrder = [...tags.filter((t) => named(t.name)), ...tags.filter((t) => !named(t.name))]
  return (
    <div className="space-y-3 rounded-lg bg-panel-alt p-4 text-sm">
      <div>
        <p className="font-medium text-ink">Who to tag</p>
        <p className="mt-1 text-dim">Pasted text can&apos;t carry a tag. In LinkedIn, delete the name, type @ and the name again, then choose the match from the list.</p>
      </div>
      <ul className="divide-y divide-edge">
        {inOrder.map(({ name, kind, url, found, at }) => (
          <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 last:pb-0">
            <span className="min-w-0">
              <span className="break-words text-ink">{name}</span>
              <span className="block text-xs text-dim">
                {at ? `Writer, ${at}` : kind === 'page' ? 'Publication' : 'Wrote it on LinkedIn'}
                {!named(name) && '. Not named in the post'}
              </span>
            </span>
            <a href={url} target="_blank" rel="noreferrer" aria-label={found ? `Open ${name} on LinkedIn` : `Search LinkedIn for ${name}`} className="shrink-0 text-accent hover:text-ink">
              {found ? (kind === 'page' ? 'Open page' : 'Open profile') : 'Search LinkedIn'}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
