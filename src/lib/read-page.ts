import { FEED_HEADERS } from './feed-fetch'
import { htmlToText } from './forwarded-email'
import { parseWebsite } from './website-scan'

const MAX_HOPS = 3
/** Far more than an article needs. The rest of a page is left unread. */
const MAX_BYTES = 2_000_000

async function firstPart(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let html = ''
  for (let size = 0; size < MAX_BYTES; ) {
    const { done, value } = await reader.read()
    if (done) return html + decoder.decode()
    size += value.length
    html += decoder.decode(value, { stream: true })
  }
  await reader.cancel()
  return html
}

/** Reads one public page. Each redirect is checked, so an article can't lead to a private address. */
export async function readPage(address: string): Promise<{ url: URL; html: string } | null> {
  try {
    let url = parseWebsite(address)
    const signal = AbortSignal.timeout(6_000)
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const res = await fetch(url, { headers: { ...FEED_HEADERS, Accept: 'text/html' }, redirect: 'manual', signal })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (next) {
        await res.body?.cancel()
        url = parseWebsite(new URL(next, url).toString())
        continue
      }
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('html')) {
        await res.body?.cancel()
        return null
      }
      return { url, html: await firstPart(res) }
    }
  } catch {
    // Down, slow or private: whoever asked goes without it
  }
  return null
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
