import { parse } from 'tldts'
import { db } from '@/lib/db'
import { feedSources } from '@/lib/schema'
import { getWorkspaceProfile } from '@/lib/company-config'
import { fetchFeed } from '@/lib/feed-fetch'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import type { SourceSuggestion } from '@/lib/llm/suggest-prompt'
import { findNearbyFeed, probeFeed } from '@/lib/source-doctor/checks'
import { getStreams } from '@/lib/stream-config'

const MAX_CHECKED = 24
/** Quieter than this and a source isn't worth following */
const MAX_AGE_DAYS = 60
const DAY = 24 * 60 * 60 * 1000

export interface CheckedSource {
  name: string
  url: string
  category: string | null
  reason: string
  latest: { title: string; date: string }
}

/** Suggestions are model output shaped by web pages, so never let one point the server inward */
export function isPublicUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  const { isIp, isIcann, domain } = parse(url)
  return !isIp && Boolean(isIcann && domain)
}

const key = (url: string) => url.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '')

/** Find the suggestion's feed and confirm it can be read and is still publishing */
export async function checkSuggestion(
  suggestion: SourceSuggestion,
  taken: string[],
  categories: string[],
): Promise<CheckedSource | null> {
  if (!isPublicUrl(suggestion.url)) return null
  try {
    const probe = await probeFeed(suggestion.url)
    let url: string | null
    if (probe.kind === 'ok') url = suggestion.url
    else if (probe.kind === 'failed') url = await findNearbyFeed(suggestion.url, taken)
    else url = probe.url
    if (!url || !isPublicUrl(url) || taken.some((t) => key(t) === key(url))) return null

    const feed = await fetchFeed(url)
    const newest = feed.items
      .map((item) => ({ title: item.title?.trim() ?? '', time: Date.parse(item.isoDate ?? item.pubDate ?? '') }))
      .filter((item) => item.title && item.time <= Date.now() + DAY)
      .sort((a, b) => b.time - a.time)[0]
    if (!newest || Date.now() - newest.time > MAX_AGE_DAYS * DAY) return null

    return {
      name: suggestion.name,
      url,
      category: categories.find((c) => c.toLowerCase() === suggestion.category?.toLowerCase()) ?? null,
      reason: suggestion.reason,
      latest: { title: newest.title.slice(0, 160), date: new Date(newest.time).toISOString() },
    }
  } catch {
    return null
  }
}

/** Ask the AI provider for new sources and keep only the ones that work today */
export async function suggestSources(): Promise<{ sources: CheckedSource[]; considered: number }> {
  const [existing, streams, profile, provider] = await Promise.all([
    db.select({ name: feedSources.name, url: feedSources.url }).from(feedSources),
    getStreams(),
    getWorkspaceProfile(),
    getLLMProviderAsync(),
  ])
  // Streams without feed categories hold direct product feedback, not feeds
  const feedStreams = streams.flatMap((s) =>
    s.categories?.length ? [{ label: s.label, description: s.description, categories: s.categories }] : [],
  )

  const suggestions = (await provider.suggestSources({ ...profile, streams: feedStreams, existing })).slice(0, MAX_CHECKED)
  const taken = existing.map((e) => e.url)
  const categories = feedStreams.flatMap((s) => s.categories)
  const checked = await Promise.all(suggestions.map((s) => checkSuggestion(s, taken, categories)))

  const seen = new Set<string>()
  const sources = checked.filter((s): s is CheckedSource => {
    if (!s || seen.has(key(s.url))) return false
    seen.add(key(s.url))
    return true
  })
  return { sources, considered: suggestions.length }
}
