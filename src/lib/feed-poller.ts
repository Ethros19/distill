import crypto from 'crypto'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { feedSources, inputs, type FeedSource } from '@/lib/schema'
import { structureLater } from '@/lib/structure-later'
import { getStreams } from '@/lib/stream-config'
import { categoryToStream } from '@/lib/stream-utils'
import { FEED_TIMEOUT_MS, fetchFeed } from '@/lib/feed-fetch'
import { topicsOf, wantsStory, type FeedTopics } from '@/lib/feed-topics'

const MAX_ITEMS_PER_POLL = 50
/** Most of a poll is waiting for the other site, so several go at once */
const FEEDS_AT_ONCE = 5
/** Longer than nearly every article, and short enough for the AI to read quickly */
const MAX_STORY_CHARS = 20_000
/** In a feed followed for a while, anything older that is new to us is backlog, such as after a new address */
const BACKLOG_MS = 30 * 24 * 60 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

interface FeedItem {
  title?: string
  isoDate?: string
  content?: string
  contentSnippet?: string
  'content:encodedSnippet'?: string
  categories?: unknown[]
}

/**
 * The stories to take from a feed, up to MAX_ITEMS_PER_POLL so an archive-style
 * feed can't flood the system. With topics chosen, it looks past the newest few
 * for this week's stories on them, but never digs up older ones: everything
 * saved now counts as this week's news.
 */
export function storiesToTake<T extends FeedItem>(items: T[], topics: FeedTopics | null | undefined, now = Date.now()): T[] {
  return items
    .filter((item, i) => i < MAX_ITEMS_PER_POLL || (item.isoDate && now - Date.parse(item.isoDate) < WEEK_MS))
    .filter((item) => wantsStory(topics, topicsOf(item)))
    .slice(0, MAX_ITEMS_PER_POLL)
}

/** So a new address for a feed doesn't bring in months of old articles as this week's news */
export const withoutBacklog = <T extends FeedItem>(items: T[], now = Date.now()): T[] =>
  items.filter((item) => !item.isoDate || !(now - Date.parse(item.isoDate) >= BACKLOG_MS))

/** The headline, then the whole article when the feed carries it, or else its teaser */
export function storyText(item: FeedItem): string {
  const teaser = item.contentSnippet || item.content || ''
  const article = item['content:encodedSnippet'] ?? ''
  const text = (article.length > teaser.length ? article : teaser)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_STORY_CHARS)
  return item.title ? `${item.title}\n\n${text}` : text
}

/**
 * Poll a single feed source: fetch, parse, dedup, insert, and trigger structuring.
 * Returns the count of new items inserted.
 */
export async function pollFeed(feedSource: FeedSource): Promise<number> {
  const feed = await Promise.race([
    fetchFeed(feedSource.url),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Feed fetch timed out')), FEED_TIMEOUT_MS),
    ),
  ])

  const taken = storiesToTake(feed.items, feedSource.topics)
  const items = feedSource.lastPolledAt ? withoutBacklog(taken) : taken

  // Pre-compute hashes for all items with links
  const candidates = items
    .filter((item) => item.link)
    .map((item) => {
      const normalizedUrl = item.link!.trim().replace(/\/+$/, '')
      return {
        item,
        normalizedUrl,
        contentHash: crypto.createHash('sha256').update(normalizedUrl).digest('hex'),
      }
    })

  if (candidates.length === 0) return 0

  // Batch dedup: single query for all hashes and URLs
  const allHashes = candidates.map((c) => c.contentHash)
  const allUrls = candidates.map((c) => c.item.link!)
  const [existingRows, existingUrlRows] = await Promise.all([
    db.select({ contentHash: inputs.contentHash }).from(inputs).where(inArray(inputs.contentHash, allHashes)),
    db.select({ feedUrl: inputs.feedUrl }).from(inputs).where(inArray(inputs.feedUrl, allUrls)),
  ])

  const existingHashes = new Set(existingRows.map((r) => r.contentHash))
  const existingUrls = new Set(existingUrlRows.map((r) => r.feedUrl))

  // Filter to genuinely new items
  const newCandidates = candidates.filter(
    (c) => !existingHashes.has(c.contentHash) && !existingUrls.has(c.item.link!),
  )

  let newCount = 0

  // A feed's category decides its stream. Without a match, the AI picks one below.
  const feedStream = categoryToStream(await getStreams(), feedSource.category)

  // Batch insert new items
  const toInsert = newCandidates
    .map((c) => {
      const rawContent = storyText(c.item)
      if (!rawContent.trim()) return null
      return {
        source: 'rss' as const,
        contributor: feedSource.name,
        rawContent,
        contentHash: c.contentHash,
        status: 'unprocessed' as const,
        stream: feedStream,
        feedSourceId: feedSource.id,
        feedUrl: c.item.link!,
        publishedAt: c.item.isoDate ? new Date(c.item.isoDate) : null,
      }
    })
    .filter((v) => v != null)

  if (toInsert.length === 0) return 0

  // Two feeds polled together can carry the same article: the first one keeps it
  const inserted = await db
    .insert(inputs)
    .values(toInsert)
    .onConflictDoNothing()
    .returning({ id: inputs.id, rawContent: inputs.rawContent })
  newCount = inserted.length

  structureLater(
    inserted.map((row) => ({
      id: row.id,
      content: row.rawContent,
      source: 'rss',
      contributor: feedSource.name,
      keepStream: Boolean(feedStream),
    })),
  )

  return newCount
}

/**
 * Poll all enabled feed sources. Called by the daily cron, before the paper is made.
 * Returns a summary of feeds polled and new items inserted.
 */
export async function pollAllDueFeeds(): Promise<{
  feedsPolled: number
  newItems: number
  errors: string[]
}> {
  const now = new Date()

  const enabledFeeds = await db
    .select()
    .from(feedSources)
    .where(eq(feedSources.enabled, true))

  const summary = { feedsPolled: 0, newItems: 0, errors: [] as string[] }

  const queue = [...enabledFeeds]
  const worker = async () => {
    for (let feed = queue.shift(); feed; feed = queue.shift()) {
      const result = await pollAndRecord(feed, now)
      if (result.ok) {
        summary.newItems += result.newItems
        summary.feedsPolled++
      } else {
        summary.errors.push(`${feed.name}: ${result.error}`)
      }
    }
  }
  await Promise.all(Array.from({ length: FEEDS_AT_ONCE }, worker))

  return summary
}

/**
 * Poll one feed and record the outcome on its row: lastPolledAt and a
 * cleared error on success, lastError on failure. Never throws.
 */
export async function pollAndRecord(
  feed: FeedSource,
  now = new Date(),
): Promise<{ ok: true; newItems: number } | { ok: false; error: string }> {
  try {
    const newItems = await pollFeed(feed)
    await db
      .update(feedSources)
      .set({ lastPolledAt: now, lastError: null })
      .where(eq(feedSources.id, feed.id))
    return { ok: true, newItems }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Failed to poll feed "${feed.name}" (${feed.url}):`, message)
    await db
      .update(feedSources)
      .set({ lastError: message })
      .where(eq(feedSources.id, feed.id))
    return { ok: false, error: message }
  }
}

/**
 * Delete a feed source. Items it already brought in are kept, just unlinked
 * (the foreign key has no cascade). Returns how many were kept.
 */
export async function removeFeed(feedId: string): Promise<number> {
  const kept = await db
    .update(inputs)
    .set({ feedSourceId: null })
    .where(eq(inputs.feedSourceId, feedId))
    .returning({ id: inputs.id })
  await db.delete(feedSources).where(eq(feedSources.id, feedId))
  return kept.length
}
