import Parser from 'rss-parser'

export const FEED_TIMEOUT_MS = 8_000

/**
 * Sent on every feed request. rss-parser's default name is blocked by some
 * publishers. The poller and the source doctor must share these headers, or
 * the doctor can report a feed as working when the poller can't read it.
 */
export const FEED_HEADERS = {
  'User-Agent': 'FeedReader/1.0 (RSS and Atom reader)',
  Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8',
}

const parser = new Parser({ headers: FEED_HEADERS, timeout: FEED_TIMEOUT_MS })

export function fetchFeed(url: string) {
  return parser.parseURL(url)
}

export async function isFeed(body: string): Promise<boolean> {
  try {
    return Array.isArray((await parser.parseString(body)).items)
  } catch {
    return false
  }
}
