'use client'

import { liveTopics } from '@/lib/live-features'
import { LINKS_MAX, sameTopic, type ProductLink } from '@/lib/product-links'

const FIELD = 'w-full min-w-0 rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none'

/** Which page shows each part of the product. The parent keeps the list, so an accepted suggestion can join it. */
export function PageLinks({
  links,
  description,
  dirty,
  busy,
  saving,
  onChange,
  onSave,
}: {
  links: ProductLink[]
  /** The saved description, which names the topics */
  description: string
  dirty: boolean
  busy: boolean
  saving: boolean
  onChange: (links: ProductLink[]) => void
  onSave: () => void
}) {
  const topics = liveTopics(description)
  const known = (name: string) => topics.some((t) => sameTopic(t, name))
  const free = (name: string) => !links.some((l) => sameTopic(l.name, name))
  const edit = (i: number, part: Partial<ProductLink>) => onChange(links.map((l, j) => (j === i ? { ...l, ...part, gone: undefined } : l)))
  const complete = links.every((l) => l.name && l.url.trim())

  return (
    <div className="space-y-4">
      {links.length === 0 && (
        <p className="text-sm text-dim">
          {topics.length > 0 ? 'No pages yet. Update from website suggests them, or add your own.' : 'Mark a feature with \u2713 in the description first. Then you can link a page to it.'}
        </p>
      )}
      {links.length > 0 && (
        <ul className="space-y-4 sm:space-y-3">
          {links.map((link, i) => (
            <li key={i}>
              <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                <select aria-label="Area or feature" value={link.name} disabled={busy} onChange={(e) => edit(i, { name: e.target.value })} className={FIELD}>
                  {!link.name && <option value="">Choose a feature</option>}
                  {link.name && !topics.includes(link.name) && <option value={link.name}>{link.name}</option>}
                  {topics.filter((t) => t === link.name || free(t)).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input aria-label={`Page for ${link.name || 'this feature'}`} value={link.url} disabled={busy} inputMode="url" placeholder="https://example.com/feature" onChange={(e) => edit(i, { url: e.target.value })} className={FIELD} />
                <div className="flex gap-3 text-sm">
                  {/^https?:\/\//.test(link.url) && <a href={link.url} target="_blank" rel="noreferrer" aria-label={`Open the page for ${link.name}`} className="text-accent hover:text-ink">Open</a>}
                  <button type="button" disabled={busy} aria-label={`Remove the page for ${link.name || 'this feature'}`} onClick={() => onChange(links.filter((_, j) => j !== i))} className="text-dim hover:text-sig-high disabled:opacity-50">Remove</button>
                </div>
              </div>
              {link.gone && <p className="mt-1 text-xs text-sig-high">This page has moved or gone, so it isn&apos;t being used. Enter its new address.</p>}
              {!link.gone && link.name && !known(link.name) && <p className="mt-1 text-xs text-sig-high">Your description no longer lists this as available, so this page isn&apos;t being used. Choose another feature.</p>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {topics.some(free) && links.length < LINKS_MAX && (
          <button type="button" disabled={busy} onClick={() => onChange([...links, { name: '', url: '' }])} className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:text-ink disabled:opacity-50">Add a page</button>
        )}
        {dirty && (
          <button type="button" disabled={busy || !complete} onClick={onSave} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{saving ? 'Checking pages\u2026' : 'Save pages'}</button>
        )}
      </div>
    </div>
  )
}
