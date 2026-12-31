import { FEED_HEADERS } from './feed-fetch'
import { htmlToText } from './forwarded-email'
import { isOutside } from './public-url'
import { parseWebsite } from './website-scan'

const MAX_HOPS = 3
/** Far more than an article needs. The rest of a page is left unread. */
const MAX_BYTES = 2_000_000

async function firstPart(res: Response, max: number): Promise<{ bytes: Buffer; whole: boolean }> {
  const reader = res.body?.getReader()
  const parts: Uint8Array[] = []
  for (let size = 0; reader && size < max; ) {
    const { done, value } = await reader.read()
    if (done) return { bytes: Buffer.concat(parts), whole: true }
    size += value.length
    parts.push(value)
  }
  await reader?.cancel()
  return { bytes: Buffer.concat(parts), whole: !reader }
}

/** Reads one public address. Each redirect is checked, so an article can't lead to a private one. */
async function readPublic(address: string, accept: string, type: RegExp, max: number): Promise<{ url: URL; bytes: Buffer; whole: boolean } | null> {
  try {
    let url = parseWebsite(address)
    const signal = AbortSignal.timeout(6_000)
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (!(await isOutside(url.toString()))) return null
      const res = await fetch(url, { headers: { ...FEED_HEADERS, Accept: accept }, redirect: 'manual', signal })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (next) {
        await res.body?.cancel()
        url = parseWebsite(new URL(next, url).toString())
        continue
      }
      if (!res.ok || !type.test(res.headers.get('content-type') ?? '')) {
        await res.body?.cancel()
        return null
      }
      return { url, ...(await firstPart(res, max)) }
    }
  } catch {
    // Down, slow or private: whoever asked goes without it
  }
  return null
}

/** Reads one public page */
export async function readPage(address: string): Promise<{ url: URL; html: string } | null> {
  const page = await readPublic(address, 'text/html', /html/, MAX_BYTES)
  return page && { url: page.url, html: new TextDecoder().decode(page.bytes) }
}

const MAX_PICTURE_BYTES = 12_000_000

/** Reads one public picture, as it was sent. Drawings in SVG are left out, because they can hold more than a picture. */
export async function readPicture(address: string): Promise<Buffer | null> {
  const picture = await readPublic(address, 'image/jpeg,image/png,image/webp,image/gif', /^image\/(jpe?g|png|webp|gif|avif)/i, MAX_PICTURE_BYTES)
  return picture?.whole ? picture.bytes : null
}

/** Keeps every character in its place, which toLowerCase doesn't for some letters */
const lowered = (html: string) => html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())

/** Parts of a page that aren't the article */
const AROUND = /<(nav|header|footer|aside|form|figure|script|style|noscript)\b/g

/** Without those parts. One that is never closed stays, or it would take the article with it. In linear time, since anyone can write a page. */
function withoutAround(html: string): string {
  const lower = lowered(html)
  const unclosed = new Set<string>()
  const kept: string[] = []
  let from = 0
  for (const { 1: tag, index } of lower.matchAll(AROUND)) {
    if (index < from || unclosed.has(tag)) continue
    const end = lower.indexOf(`</${tag}>`, index)
    if (end < 0) {
      unclosed.add(tag)
      continue
    }
    kept.push(html.slice(from, index), ' ')
    from = end + tag.length + 3
  }
  return kept.join('') + html.slice(from)
}

/** From where this first opens to where it last closes */
function within(html: string, opens: RegExp, closes: string): string | null {
  const lower = lowered(html)
  const start = lower.search(opens)
  const end = lower.lastIndexOf(closes)
  return start >= 0 && end > start ? html.slice(start, end) : null
}

/** The article on a page, as text. Empty when it can't be told from the rest. */
export function articleText(html: string): string {
  const inside = within(html, /<article\b/, '</article>') ?? within(html, /<main\b/, '</main>') ?? html
  const lines = htmlToText(withoutAround(inside)).replace(/ ?<(?:https?:|mailto:|\/|#)[^<>\n]*>/g, '').split('\n')
  // Menus and buttons are short lines on their own. A heading is too, so one is kept when a paragraph follows it.
  const prose = (line = '') => line.length > 60 || /[.!?:;\u201d"]$/.test(line)
  const kept = lines.filter((line) => line.trim())
  return kept.filter((line, i) => prose(line) || (line.length > 12 && prose(kept[i + 1]) && (kept[i + 1]?.length ?? 0) > 60)).join('\n').trim()
}
