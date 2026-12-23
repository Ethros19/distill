'use client'

import { useState } from 'react'
import { liveTopics } from '@/lib/live-features'
import { LINKS_MAX, sameTopic, type ProductLink } from '@/lib/product-links'

const FIELD = 'w-full min-w-0 rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none'

/** Twice as wide as the email shows it, so it is sharp on phones */
const PICTURE_WIDTH = 1088

/** Makes it small enough for an email, then saves it. Answers with its id. */
async function upload(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => null)
  if (!picture) throw new Error("That picture couldn't be opened. Choose a PNG or JPEG.")
  const scale = Math.min(1, PICTURE_WIDTH / picture.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * scale)
  canvas.height = Math.round(picture.height * scale)
  const pen = canvas.getContext('2d')!
  const save = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.88))
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
  // PNG keeps the text in screenshots crisp, but makes photos large
  let blob = await save('image/png')
  if (!blob || blob.size > 500_000) {
    pen.globalCompositeOperation = 'destination-over'
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    blob = await save('image/jpeg')
  }
  const res = await fetch('/api/settings/product-context/picture', { method: 'POST', body: blob })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? "The picture wasn't added. Try again.")
  return data.id
}

/** Which page shows each part of the product. The parent keeps the list, so an accepted suggestion can join it. */
export function PageLinks({
  links,
  description,
  dirty,
  busy,
  saving,
  onChange,
  onSave,
  onError,
}: {
  links: ProductLink[]
  /** The saved description, which names the topics */
  description: string
  dirty: boolean
  busy: boolean
  saving: boolean
  onChange: (links: ProductLink[]) => void
  onSave: () => void
  /** Blank clears the last one */
  onError: (message: string) => void
}) {
  const [uploading, setUploading] = useState<number | null>(null)
  // The list can't change while a picture is on its way to one of its rows
  const locked = busy || uploading !== null
  const topics = liveTopics(description)
  const known = (name: string) => topics.some((t) => sameTopic(t, name))
  const free = (name: string) => !links.some((l) => sameTopic(l.name, name))
  const edit = (i: number, part: Partial<ProductLink>) => onChange(links.map((l, j) => (j === i ? { ...l, ...part, ...('url' in part ? { gone: undefined } : {}) } : l)))

  async function addPicture(i: number, file: File) {
    setUploading(i)
    onError('')
    try {
      edit(i, { picture: await upload(file) })
    } catch (e) {
      onError(e instanceof Error ? e.message : "The picture wasn't added. Try again.")
    } finally {
      setUploading(null)
    }
  }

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
                <select aria-label="Area or feature" value={link.name} disabled={locked} onChange={(e) => edit(i, { name: e.target.value })} className={FIELD}>
                  {!link.name && <option value="">Choose a feature</option>}
                  {link.name && !topics.includes(link.name) && <option value={link.name}>{link.name}</option>}
                  {topics.filter((t) => t === link.name || free(t)).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input aria-label={`Page for ${link.name || 'this feature'}`} value={link.url} disabled={locked} inputMode="url" placeholder="https://example.com/feature" onChange={(e) => edit(i, { url: e.target.value })} className={FIELD} />
                <div className="flex gap-3 text-sm">
                  {/^https?:\/\//.test(link.url) && <a href={link.url} target="_blank" rel="noreferrer" aria-label={`Open the page for ${link.name}`} className="text-accent hover:text-ink">Open</a>}
                  <button type="button" disabled={locked} aria-label={`Remove the page for ${link.name || 'this feature'}`} onClick={() => onChange(links.filter((_, j) => j !== i))} className="text-dim hover:text-sig-high disabled:opacity-50">Remove</button>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-3 text-sm">
                {link.picture && (
                  // eslint-disable-next-line @next/next/no-img-element -- already the size it is shown at in the email
                  <img src={`/product-picture/${link.picture}`} alt={`Picture for ${link.name}`} className="h-16 w-auto max-w-40 rounded border border-edge object-contain" />
                )}
                <label className={`rounded text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${locked ? 'opacity-50' : 'cursor-pointer hover:text-ink'}`}>
                  {uploading === i ? 'Adding\u2026' : link.picture ? 'Change picture' : 'Add a picture'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={locked}
                    aria-label={`${link.picture ? 'Change' : 'Add a'} picture for ${link.name || 'this feature'}`}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) addPicture(i, file)
                    }}
                  />
                </label>
                {link.picture && <button type="button" disabled={locked} aria-label={`Remove the picture for ${link.name}`} onClick={() => edit(i, { picture: undefined })} className="text-dim hover:text-sig-high disabled:opacity-50">Remove picture</button>}
              </div>
              {link.gone && <p className="mt-1 text-xs text-sig-high">This page has moved or gone, so it isn&apos;t being used. Enter its new address.</p>}
              {!link.gone && link.name && !known(link.name) && <p className="mt-1 text-xs text-sig-high">Your description no longer lists this as available, so this page isn&apos;t being used. Choose another feature.</p>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {topics.some(free) && links.length < LINKS_MAX && (
          <button type="button" disabled={locked} onClick={() => onChange([...links, { name: '', url: '' }])} className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:text-ink disabled:opacity-50">Add a page</button>
        )}
        {dirty && (
          <button type="button" disabled={locked || !complete} onClick={onSave} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">{saving ? 'Checking pages\u2026' : 'Save pages'}</button>
        )}
      </div>
    </div>
  )
}
