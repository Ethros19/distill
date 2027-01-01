import { IssueFileSchema, LOADED_PICTURE, type LoadedIssue } from '@/lib/issue-file'
import { MARKDOWN_PARTS } from '@/lib/topic-issue'
import { uploadPicture } from '../components/upload-picture'
import type { Act } from './act'

/** Bigger than any issue with a few pictures */
const MAX_BYTES = 12_000_000

/** Saves the pictures the file carries, and points the text at them */
async function unpack(file: File): Promise<LoadedIssue> {
  if (file.size > MAX_BYTES) throw new Error('That file is too large. Use smaller pictures.')
  const parsed = IssueFileSchema.safeParse(await file.text().then(JSON.parse).catch(() => null))
  if (!parsed.success) throw new Error(parsed.error.issues[0].path.length === 0 ? "That file can't be read. Choose a Distill issue file, which ends in .json." : `Something in that file isn't right: ${parsed.error.issues[0].message}`)
  const { pictures, picture, ...words } = parsed.data
  const ids = new Map<string, string>()
  // One at a time: each is a request of its own
  for (const [name, data] of Object.entries(pictures)) {
    const type = data.slice(5, data.indexOf(';'))
    const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    ids.set(name, await uploadPicture(new File([bytes], name, { type })))
  }
  const point = (text: string) => text.replace(LOADED_PICTURE, (whole, name: string) => (ids.has(name) ? `(/product-picture/${ids.get(name)})` : whole))
  const photo = picture && ids.get(picture.name)
  return { ...words, ...Object.fromEntries(MARKDOWN_PARTS.map((part) => [part, point(words[part])])), take: point(words.take), photoAlt: picture?.alt ?? '', ...(photo ? { photo } : {}) }
}

/** Puts in an article that was written outside Distill */
export function LoadIssue({ act, label }: { act: Act; label: string }) {
  const { busy, doing } = act

  const load = (file: File) => act.run('load', async () => ({ action: 'load', issue: await unpack(file) }), 'Loaded.')

  return (
    <div className="space-y-3">
      <label className={`inline-block rounded text-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${busy ? 'opacity-50' : 'cursor-pointer hover:text-ink'}`}>
        {busy && doing === 'load' ? 'Loading\u2026' : label}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) load(file)
          }}
        />
      </label>
    </div>
  )
}
