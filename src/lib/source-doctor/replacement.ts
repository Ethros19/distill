import { getDomain } from 'tldts'
import { desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { fetchFeed } from '@/lib/feed-fetch'
import type { LLMProvider } from '@/lib/llm/provider'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { isPublicUrl } from '@/lib/public-url'
import { feedSources, inputs, settings, type FeedSource } from '@/lib/schema'
import { rhythmOf } from './quiet'
import { redact, type Finding } from './types'

const DAY = 24 * 60 * 60 * 1000
const KEY = 'feed_replacements'
/** Web searches a run, to keep its time and cost bounded */
const MAX_SEARCHES = 3
const SEARCH_TIMEOUT_MS = 80_000
/** The AI can't open what it finds, so the first answer may hold only dead addresses */
const ROUNDS = 2
/** The daily run doesn't pay again for a search that found nothing before this. A person's run does. */
const SEARCH_AGAIN_DAYS = 14

/** Findings about a feed that won't come back at its address */
const DEAD = /^feed:([0-9a-f-]{36}):(?:quiet|gone|not_feed|no_site)$/

/** Many publications share these, so being on one proves nothing */
const SHARED_SITES = ['medium.com', 'youtube.com', 'linkedin.com', 'github.com', 'github.io', 'feedburner.com', 'reddit.com', 'x.com', 'facebook.com', 'news.google.com']

interface Article {
  title: string
  link: string
}

export interface Replacement {
  url: string
  /** same: it carries articles we already have. site: its articles are on the same website. */
  proof: 'same' | 'site'
  /** On the website its articles are on */
  ownFeed: boolean
  latest: { title: string; date: string }
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const address = (url: string) => url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
const site = (url: string) => address(url).split('/')[0]

/** Whether two lists of articles are from one publication, judged by the articles and never by a name */
export function samePublication(known: Article[], found: Article[]): Replacement['proof'] | null {
  const links = new Set(known.map((a) => address(a.link)))
  // A short headline, such as "Weekly update", can be anybody's
  const titles = new Set(known.map((a) => plain(a.title)).filter((t) => t.length >= 20))
  const shared = found.filter((a) => links.has(address(a.link)) || titles.has(plain(a.title)))
  if (shared.length >= 2) return 'same'

  const sites = new Set(known.map((a) => site(a.link)).filter((s) => s && !SHARED_SITES.includes(s)))
  const there = found.filter((a) => sites.has(site(a.link)))
  return found.length > 0 && there.length > found.length / 2 ? 'site' : null
}

const articlesOf = (items: { title?: string; link?: string }[]) => items.flatMap((i) => (i.link ? [{ title: i.title?.trim() ?? '', link: i.link }] : []))

/** An address counts only if it can be read now, is still publishing and is the same publication. Otherwise, why not. */
async function checkReplacement(url: string, known: Article[], taken: string[]): Promise<Replacement | string> {
  if (!isPublicUrl(url)) return 'not a public address'
  if (taken.some((t) => address(t) === address(url))) return 'already followed'
  try {
    const { items } = await fetchFeed(url)
    const dated = items
      .map((i) => ({ title: i.title?.trim() ?? '', time: Date.parse(i.isoDate ?? '') }))
      .filter((i) => i.time <= Date.now())
      .sort((a, b) => b.time - a.time)
    const rhythm = rhythmOf(dated.map((i) => new Date(i.time)))
    const proof = samePublication(known, articlesOf(items))
    if (!rhythm) return 'no dated articles'
    if (rhythm.quiet) return `nothing new since ${rhythm.last.toISOString().slice(0, 10)}`
    if (!proof) return 'a different publication'
    const ownFeed = items.some((i) => i.link && getDomain(i.link) === getDomain(url))
    return { url, proof, ownFeed, latest: { title: dated[0].title.slice(0, 160), date: new Date(dated[0].time).toISOString() } }
  } catch (error) {
    return `could not be read as a feed (${redact(error instanceof Error ? error.message : String(error)).slice(0, 100)})`
  }
}

/** What each search found, by feed. `for` is the address it was for, so a feed that moved is searched afresh. */
type Searches = Record<string, { for: string; at: string; url: string | null }>

async function loadSearches(): Promise<Searches> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, KEY) })
  try {
    return JSON.parse(row?.value ?? '{}') as Searches
  } catch {
    return {}
  }
}

/** Articles this feed brought in, newest first. Known even when the feed can't be read any more. */
async function knownArticles(feed: FeedSource): Promise<Article[]> {
  const rows = await db
    .select({ rawContent: inputs.rawContent, link: inputs.feedUrl })
    .from(inputs)
    .where(eq(inputs.feedSourceId, feed.id))
    .orderBy(desc(inputs.createdAt))
    .limit(60)
  return rows.flatMap((r) => (r.link ? [{ title: r.rawContent.split('\n')[0].trim(), link: r.link }] : []))
}

async function search(provider: LLMProvider, feed: FeedSource, known: Article[], taken: string[]): Promise<Replacement | null> {
  const tried = new Map<string, string>()
  for (let round = 0; round < ROUNDS; round++) {
    const urls = await inTime(
      provider.findFeed!({ name: feed.name, url: feed.url, articles: known, tried: [...tried].map(([url, why]) => ({ url, why })) }),
    )
    const checked = await Promise.all(urls.filter((url) => !tried.has(url)).map(async (url) => ({ url, result: await checkReplacement(url, known, taken) })))
    const good = checked.flatMap(({ result }) => (typeof result === 'string' ? [] : [result]))
    if (good.length > 0) return good.find((r) => r.proof === 'same') ?? good[0]
    for (const { url, result } of checked) tried.set(url, String(result))
  }
  console.warn('[doctor] no new address for %s: %s', feed.name, tried.size > 0 ? [...tried].map(([url, why]) => `${url} ${why}`).join('; ') : 'none suggested')
  return null
}

async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The search took too long')), SEARCH_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

const onDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

function withReplacement(finding: Finding, feed: FeedSource, { url, proof, ownFeed, latest }: Replacement): Finding {
  return {
    ...finding,
    title: `${finding.title.replace(/\.$/, '')}. Found a working feed for it`,
    detail: [
      `Current: ${feed.url}`,
      `Working feed: ${url}`,
      `Its latest article is "${latest.title}" (${onDay(latest.date)}).`,
      proof === 'same' ? 'It carries articles you already have from this source.' : 'Its articles are on the same website, but open it first: it may cover different content.',
      ...(ownFeed ? [] : ['It is not on the publication\'s own website. Someone else keeps it, so it could stop one day too.']),
    ].join('\n'),
    fix: { action: 'update_feed_url', label: 'Use the new address', params: { feedId: feed.id, url } },
    moreFixes: [finding.fix, ...(finding.moreFixes ?? [])].filter((f) => f !== undefined),
  }
}

/**
 * Look on the web for a new address for feeds that died, and offer it. Only a
 * person can accept it. `again` searches even where a recent search found nothing.
 */
export async function offerReplacements(findings: Finding[], { again = false, now = Date.now() } = {}): Promise<Finding[]> {
  const dead = findings.flatMap((f) => (f.fix?.action === 'update_feed_url' ? [] : (f.id.match(DEAD)?.[1] ?? [])))
  if (dead.length === 0) return findings
  try {
    const provider = await getLLMProviderAsync()
    const [feeds, all, searches] = await Promise.all([
      db.select().from(feedSources).where(inArray(feedSources.id, dead)),
      db.select({ url: feedSources.url }).from(feedSources),
      loadSearches(),
    ])
    const taken = all.map((f) => f.url)
    const past = (feed: FeedSource) => {
      const last = searches[feed.id]
      return last?.for === feed.url ? last : undefined
    }
    const due = provider.findFeed
      ? feeds
          .filter((f) => again || now - Date.parse(past(f)?.at ?? '1970-01-01') > SEARCH_AGAIN_DAYS * DAY)
          // Longest ago first, so none is left out for good
          .sort((a, b) => Date.parse(past(a)?.at ?? '1970-01-01') - Date.parse(past(b)?.at ?? '1970-01-01'))
          .slice(0, MAX_SEARCHES)
      : []

    const offers = new Map<string, Finding>()
    const next: Searches = {}
    await Promise.all(
      feeds.map(async (feed) => {
        const known = await knownArticles(feed)
        // Without its articles there is nothing to tell the publication by
        if (known.length === 0) return
        // One found earlier is checked again each time, since it may have died too
        const last = past(feed)
        const earlier = last?.url ? await checkReplacement(last.url, known, taken) : null
        let found = typeof earlier === 'string' ? null : earlier
        const finding = findings.find((f) => f.id.startsWith(`feed:${feed.id}:`))
        if (last) next[feed.id] = last
        if (!found && due.includes(feed)) {
          try {
            found = await search(provider, feed, known, taken)
            next[feed.id] = { for: feed.url, at: new Date(now).toISOString(), url: found?.url ?? null }
          } catch (error) {
            console.error('[doctor] looking for a feed failed:', error instanceof Error ? error.message : error)
            if (finding) offers.set(finding.id, { ...finding, detail: [finding.detail, 'The search for a new address failed this time. Run the checks again to retry it.'].filter(Boolean).join('\n') })
          }
        }
        if (found && finding) offers.set(finding.id, withReplacement(finding, feed, found))
      }),
    )
    const value = JSON.stringify(next)
    await db
      .insert(settings)
      .values({ key: KEY, value, updatedAt: new Date(now) })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date(now) } })
    return findings.map((f) => offers.get(f.id) ?? f)
  } catch (error) {
    // The problem itself is still worth reporting
    console.error('[doctor] replacements failed:', error instanceof Error ? error.message : error)
    return findings
  }
}
