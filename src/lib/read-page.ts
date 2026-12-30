import { FEED_HEADERS } from './feed-fetch'
import { htmlToText } from './forwarded-email'
import { parseWebsite } from './website-scan'

const MAX_HOPS = 3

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
      return { url, html: await res.text() }
    }
  } catch {
    // Down, slow or private: whoever asked goes without it
  }
  return null
}

/** Parts of a page that aren't the article */
const AROUND = /<(nav|header|footer|aside|form|figure|script|style|noscript)\b[\s\S]*?<\/\1>/gi

/** The article on a page, as text. Empty when it can't be told from the rest. */
export function articleText(html: string): string {
  const inside = html.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? html.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? html
  const lines = htmlToText(inside.replace(AROUND, ' ')).replace(/ ?<(?:https?:|mailto:|\/|#)[^>]*>/g, '').split('\n')
  // Menus and buttons are short lines on their own. A heading is too, so one is kept when a paragraph follows it.
  const prose = (line = '') => line.length > 60 || /[.!?:;\u201d"]$/.test(line)
  const kept = lines.filter((line) => line.trim())
  return kept.filter((line, i) => prose(line) || (line.length > 12 && prose(kept[i + 1]) && (kept[i + 1]?.length ?? 0) > 60)).join('\n').trim()
}
