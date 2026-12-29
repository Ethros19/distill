import { LINEAR_SOURCES } from '@/lib/source-roles'
import { appUrl } from '@/lib/app-url'
import { getEmailConfig, getLinearConfig } from '@/lib/integration-config'
import { and, count, eq, inArray, lt, max, min } from 'drizzle-orm'
import { db } from '@/lib/db'
import { feedSources, inputs, settings, type FeedSource } from '@/lib/schema'
import {
  GranolaApiError,
  getGranolaApiKey,
  getLastSyncResult,
  getSelectedFolderIds,
  getSyncState,
  listFolders,
} from '@/lib/granola'
import { SECRET_SETTING_KEYS, decryptSecret, isEncrypted, isSecretsConfigured } from '@/lib/secrets'
import { FEED_HEADERS, fetchFeed, isFeed } from '@/lib/feed-fetch'
import { topicsOf, wantsStory } from '@/lib/feed-topics'
import { describeFeedError } from '@/lib/feed-errors'
import { getKeptQuiet, getLeftOff, saveKeptQuiet, saveLeftOff } from './left-off'
import { QUIET_DAYS, everyDays, rhythmOf } from './quiet'
import { disableFeedFix, redact, removeFeedFix, type Finding } from './types'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const PROBE_TIMEOUT_MS = 8_000
/** Errored feeds probed per run, to stay inside the function time limit */
const MAX_FEED_PROBES = 15

function message(error: unknown): string {
  return redact(error instanceof Error ? error.message : String(error))
}

function ago(date: Date): string {
  const hours = Math.round((Date.now() - date.getTime()) / HOUR)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)} days ago`
}

// ---------------------------------------------------------------------------
// Processing pipeline
// ---------------------------------------------------------------------------

export async function checkPipeline(): Promise<Finding[]> {
  const findings: Finding[] = []

  if (!process.env.CRON_SECRET) {
    findings.push({
      id: 'pipeline:cron-secret',
      sourceType: 'pipeline',
      sourceName: 'Scheduled jobs',
      severity: 'error',
      title: 'CRON_SECRET is not set, so daily syncs and retries are refused',
      detail: 'Generate one with `openssl rand -hex 32` and add it as an environment variable in Vercel.',
    })
  }

  const [stuck] = await db
    .select({ n: count(), oldest: min(inputs.createdAt) })
    .from(inputs)
    .where(and(eq(inputs.status, 'unprocessed'), lt(inputs.createdAt, new Date(Date.now() - 2 * HOUR))))

  if (stuck && stuck.n > 0) {
    findings.push({
      id: 'pipeline:unprocessed',
      sourceType: 'pipeline',
      sourceName: 'AI structuring',
      severity: stuck.n > 20 ? 'error' : 'warning',
      title: `${stuck.n} input${stuck.n === 1 ? ' is' : 's are'} stuck waiting for AI structuring`,
      detail: stuck.oldest ? `Oldest arrived ${ago(new Date(stuck.oldest))}. They stay out of synthesis until structured.` : undefined,
      fix: { action: 'retry_unprocessed', label: 'Retry structuring' },
    })
  }

  // Saved credentials that can no longer be decrypted (master key changed or lost)
  if (isSecretsConfigured()) {
    const rows = await db.select().from(settings)
    for (const row of rows) {
      if (!(SECRET_SETTING_KEYS as readonly string[]).includes(row.key) || !isEncrypted(row.value)) continue
      try {
        decryptSecret(row.value, row.key)
      } catch {
        findings.push({
          id: `pipeline:secret:${row.key}`,
          sourceType: 'pipeline',
          sourceName: 'Saved keys',
          severity: 'error',
          title: `The saved ${row.key.replace('api_key_', '')} key can't be decrypted`,
          detail:
            'SECRETS_ENCRYPTION_KEY has changed since it was saved. Restore the old master key from your password manager, or remove the saved key and enter it again.',
          fix: { action: 'remove_undecryptable_secret', label: 'Remove saved key', params: { key: row.key } },
        })
      }
    }
  }

  return findings
}

// ---------------------------------------------------------------------------
// RSS feeds
// ---------------------------------------------------------------------------

type Probe =
  | { kind: 'ok' }
  /** nearby: a different feed on the same site, which may cover other content */
  | { kind: 'moved' | 'discovered' | 'nearby'; url: string }
  | { kind: 'failed'; error: string }

async function fetchText(url: string): Promise<{ status: number; finalUrl: string; type: string; body: string }> {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    headers: FEED_HEADERS,
    cache: 'no-store',
  })
  return { status: res.status, finalUrl: res.url || url, type: res.headers.get('content-type') ?? '', body: await res.text() }
}

/** Find <link rel="alternate" type="application/rss+xml|atom+xml"> on an HTML page */
function discoverFeedLinks(html: string, base: string): string[] {
  const links: string[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel=["']?alternate/i.test(tag)) continue
    if (!/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1]
    if (!href) continue
    try {
      links.push(new URL(href, base).toString())
    } catch {
      // ignore malformed
    }
  }
  return links
}

const COMMON_FEED_PATHS = ['feed', 'rss.xml', 'feed.xml', 'atom.xml', 'rss', 'index.xml']

const sameUrl = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, '')

/** The address of a working feed at `url`, or null */
async function workingFeed(url: string): Promise<string | null> {
  try {
    const res = await fetchText(url)
    return res.status < 400 && (await isFeed(res.body)) ? res.finalUrl : null
  } catch {
    return null
  }
}

/**
 * Look for another feed on the same site: first any the home page links to,
 * then the usual addresses. Only for feeds that are gone or were never feeds;
 * a site that refuses us isn't searched. `taken` are addresses already in use.
 */
export async function findNearbyFeed(url: string, taken: string[] = []): Promise<string | null> {
  const usable = (u: string) => !/comments/i.test(u) && ![url, ...taken].some((t) => sameUrl(t, u))
  const { origin, pathname } = new URL(url)

  let linked: string[] = []
  try {
    const home = await fetchText(origin)
    if (home.status < 400) linked = discoverFeedLinks(home.body, home.finalUrl)
  } catch {
    // no home page: still try the usual addresses
  }

  // Closest first: /blog/rss.xml before /rss.xml
  const section = pathname.split('/').filter(Boolean)[0]
  const folders = section && !/^(feed|rss|atom|index)\b/i.test(section) ? [`${origin}/${section}`, origin] : [origin]
  const guesses = folders.flatMap((folder) => COMMON_FEED_PATHS.map((path) => `${folder}/${path}`))

  const fromHome = await Promise.all(linked.filter(usable).slice(0, 3).map(workingFeed))
  const linkedHit = fromHome.find((u) => u && usable(u))
  if (linkedHit) return linkedHit

  // A guess that redirects to another site isn't this publisher's feed
  const guessed = await Promise.all(guesses.filter(usable).map(workingFeed))
  return guessed.find((u) => u && usable(u) && siteOf(u) === siteOf(url)) ?? null
}

export async function probeFeed(url: string): Promise<Probe> {
  let res
  try {
    res = await fetchText(url)
  } catch (error) {
    // fetch() hides the useful part (e.g. ENOTFOUND) in the cause
    const cause = error instanceof Error && error.cause ? ` (${message(error.cause)})` : ''
    return { kind: 'failed', error: message(error) + cause }
  }

  if (res.status >= 400) return { kind: 'failed', error: `HTTP ${res.status}` }

  if (await isFeed(res.body)) {
    const moved = res.finalUrl.replace(/\/+$/, '') !== url.replace(/\/+$/, '')
    return moved ? { kind: 'moved', url: res.finalUrl } : { kind: 'ok' }
  }

  if (/html/i.test(res.type) || /<html/i.test(res.body.slice(0, 2000))) {
    for (const candidate of discoverFeedLinks(res.body, res.finalUrl).slice(0, 3)) {
      try {
        const alt = await fetchText(candidate)
        if (alt.status < 400 && (await isFeed(alt.body))) return { kind: 'discovered', url: alt.finalUrl }
      } catch {
        // try the next candidate
      }
    }
  }
  return { kind: 'failed', error: 'Feed not recognized as RSS 1 or 2.' }
}

function feedHref(feed: FeedSource): string {
  return `/dashboard/sources#feed-${feed.id}`
}

export function feedFinding(feed: FeedSource, probe: Probe): Finding {
  const base = { sourceType: 'feeds' as const, sourceName: `RSS: ${feed.name}`, href: feedHref(feed) }
  const pollAgain = { action: 'repoll_feed' as const, label: 'Poll again', params: { feedId: feed.id } }

  if (probe.kind === 'ok' && !feed.enabled) {
    return {
      ...base,
      id: `feed:${feed.id}:works-off`,
      severity: 'info',
      title: 'This source is off, but it works now',
      detail: "It isn't checked while it's off. Turn it on to bring in new articles every day.",
      fix: { action: 'enable_feed', label: 'Turn on', params: { feedId: feed.id } },
      moreFixes: [{ action: 'keep_feed_off', label: 'Leave off', params: { feedId: feed.id } }],
    }
  }

  if (probe.kind === 'ok') {
    return {
      ...base,
      id: `feed:${feed.id}:recovered`,
      severity: 'warning',
      title: 'The last poll failed, but the feed works now',
      detail: 'Poll again to bring in what was missed.',
      fix: pollAgain,
    }
  }

  if (probe.kind !== 'failed') {
    return {
      ...base,
      id: `feed:${feed.id}:moved`,
      severity: 'error',
      title: {
        moved: 'The feed has moved',
        discovered: 'This address is a web page; found its feed',
        nearby: "This feed doesn't work, but the site has another one",
      }[probe.kind],
      detail: [
        `Current: ${feed.url}`,
        `Working feed: ${probe.url}`,
        ...(probe.kind === 'nearby' ? ['Open it first: it may cover different content.'] : []),
        ...(feed.enabled ? [] : ['This source is turned off, so turn it on after changing the address.']),
      ].join('\n'),
      fix: { action: 'update_feed_url', label: 'Use the new address', params: { feedId: feed.id, url: probe.url } },
      moreFixes: probe.kind === 'nearby' ? [removeFeedFix(feed.id, feed.name)] : undefined,
    }
  }

  const info = describeFeedError(probe.error, feed)
  const temporary = info.kind === 'busy' || (info.kind === 'site_down' && !info.dead)
  const retry = temporary || info.kind === 'unknown'
  return {
    ...base,
    id: `feed:${feed.id}:${info.kind}`,
    severity: temporary ? 'warning' : 'error',
    title: info.summary,
    detail: `${feed.url}\n${info.advice}`,
    unknownError: info.kind === 'unknown' ? probe.error : undefined,
    fix: retry ? pollAgain : disableFeedFix(feed.id),
    moreFixes: temporary ? undefined : [...(retry ? [disableFeedFix(feed.id)] : []), removeFeedFix(feed.id, feed.name)],
  }
}

/** Confirm "ok" with the poller's own client, so the doctor never promises a poll that then fails. */
async function diagnoseFeed(feed: FeedSource, taken: string[]): Promise<Finding> {
  let probe = await probeFeed(feed.url)
  if (probe.kind === 'ok') {
    try {
      await fetchFeed(feed.url)
    } catch (error) {
      probe = { kind: 'failed', error: message(error) }
    }
  }
  if (probe.kind === 'failed' && ['gone', 'not_feed'].includes(describeFeedError(probe.error, feed).kind)) {
    const url = await findNearbyFeed(feed.url, taken)
    if (url) probe = { kind: 'nearby', url }
  }
  return feedFinding(feed, probe)
}

const datesOf = (items: { isoDate?: string }[]) => items.flatMap((i) => (i.isoDate ? [new Date(i.isoDate)] : [])).filter((d) => !isNaN(d.getTime()))
const onDay = (date: Date) => date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** A feed can load without a problem and still bring nothing, because nobody updates it any more */
async function checkQuiet(feed: FeedSource, taken: string[]): Promise<Finding | null> {
  // One that stopped loading since its last poll is reported once that poll fails
  const feedNow = await fetchFeed(feed.url).catch(() => null)
  if (!feedNow) return null
  const base = { sourceType: 'feeds' as const, sourceName: `RSS: ${feed.name}`, href: feedHref(feed), severity: 'warning' as const }
  const keep = { action: 'keep_quiet_feed' as const, label: 'Keep following', params: { feedId: feed.id } }
  const others = [disableFeedFix(feed.id), removeFeedFix(feed.id, feed.name)]

  const rhythm = rhythmOf(datesOf(feedNow.items))
  // A feed without dates can't be judged
  if (!rhythm) return null

  if (!rhythm.quiet) {
    const wanted = rhythmOf(datesOf(feedNow.items.filter((item) => wantsStory(feed.topics, topicsOf(item)))))
    if (!feed.topics || (wanted && Date.now() - wanted.last.getTime() < QUIET_DAYS * DAY)) return null
    return {
      ...base,
      id: `feed:${feed.id}:quiet`,
      title: 'It still publishes, but nothing on the topics you chose',
      detail: `Its latest article is from ${onDay(rhythm.last)}. Open the source and choose other topics, or take every story.`,
      fix: keep,
      moreFixes: others,
    }
  }

  const nearby = await findNearbyFeed(feed.url, taken)
  const newer = nearby && rhythmOf(datesOf((await fetchFeed(nearby).catch(() => ({ items: [] }))).items))
  if (nearby && newer && !newer.quiet) {
    return {
      ...base,
      id: `feed:${feed.id}:quiet`,
      title: `Nothing new since ${onDay(rhythm.last)}, but the site has a newer feed`,
      detail: `Current: ${feed.url}\nNewer feed: ${nearby}\nOpen it first: it may cover different content.`,
      fix: { action: 'update_feed_url', label: 'Use the new address', params: { feedId: feed.id, url: nearby } },
      moreFixes: [keep, ...others],
    }
  }
  return {
    ...base,
    id: `feed:${feed.id}:quiet`,
    title: `Nothing new since ${onDay(rhythm.last)}`,
    detail: [
      feed.url,
      `The feed loads, but nothing is being added to it.${rhythm.usualGap === null ? '' : ` It used to publish about ${everyDays(rhythm.usualGap)}.`}`,
      'Look at the website: if it has newer articles, this feed was abandoned and needs a new address. If not, the publication has stopped.',
    ].join('\n'),
    fix: keep,
    moreFixes: others,
  }
}

/** Feeds that work but have stopped bringing anything */
async function checkQuietFeeds(feeds: FeedSource[], taken: string[]): Promise<Finding[]> {
  if (feeds.length === 0) return []
  const rows = await db
    .select({ feedId: inputs.feedSourceId, last: max(inputs.createdAt) })
    .from(inputs)
    .where(inArray(inputs.feedSourceId, feeds.map((f) => f.id)))
    .groupBy(inputs.feedSourceId)
  const lastSaved = new Map(rows.map((r) => [r.feedId, r.last]))
  // Most brought something this month, so only the rest are fetched
  const idle = feeds.filter((f) => Date.now() - new Date(lastSaved.get(f.id) ?? f.createdAt).getTime() > QUIET_DAYS * DAY)

  const kept = await getKeptQuiet()
  const stillQuiet = kept.filter((id) => idle.some((f) => f.id === id))
  if (stillQuiet.length < kept.length) await saveKeptQuiet(stillQuiet)

  const found = await Promise.all(idle.filter((f) => !stillQuiet.includes(f.id)).slice(0, MAX_FEED_PROBES).map((f) => checkQuiet(f, taken)))
  return found.filter((f) => f !== null)
}

export async function checkFeeds(): Promise<Finding[]> {
  const all = await db.select().from(feedSources)
  const feeds = all.filter((f) => f.enabled)

  const addresses = all.map((f) => f.url)
  const broken = feeds.filter((f) => f.lastError).slice(0, MAX_FEED_PROBES)
  const off = all.filter((f) => !f.enabled)
  const isDead = (f: FeedSource) => f.lastError !== null && describeFeedError(f.lastError, f).dead

  // Turning a feed on undoes "leave off", so it can be suggested again another time
  const leftOff = await getLeftOff()
  const stillOff = leftOff.filter((id) => off.some((f) => f.id === id))
  if (stillOff.length < leftOff.length) await saveLeftOff(stillOff)

  // Turned off and dead: look for a new address. Otherwise only see if it works.
  const offToProbe = [...off.filter(isDead), ...off.filter((f) => !isDead(f) && !stillOff.includes(f.id))]
  const [findings, offFindings] = await Promise.all([
    Promise.all(broken.map((f) => diagnoseFeed(f, addresses))),
    Promise.all(
      offToProbe.slice(0, MAX_FEED_PROBES - broken.length).map(async (f) => {
        if (isDead(f)) return { feed: f, finding: await diagnoseFeed(f, addresses) }
        const works = await fetchFeed(f.url).then(() => true, () => false)
        return { feed: f, finding: works ? feedFinding(f, { kind: 'ok' }) : null }
      }),
    ),
  ])

  const working = new Set<string>()
  for (const { feed, finding } of offFindings) {
    if (finding?.fix?.action === 'enable_feed') {
      working.add(feed.id)
      if (!stillOff.includes(feed.id)) findings.push(finding)
    } else if (finding?.fix?.action === 'update_feed_url') {
      working.add(feed.id)
      findings.push(finding)
    }
  }

  // Turned off and broken: nothing left to do but fix the address or clear it out
  for (const feed of off.filter(isDead)) {
    if (working.has(feed.id)) continue
    const info = describeFeedError(feed.lastError!, feed)
    findings.push({
      id: `feed:${feed.id}:off-dead`,
      sourceType: 'feeds',
      sourceName: `RSS: ${feed.name}`,
      severity: 'warning',
      title: `Turned off and not working. ${info.summary}`,
      detail: `${feed.url}\n${info.advice}`,
      fix: removeFeedFix(feed.id, feed.name),
      href: feedHref(feed),
    })
  }

  // Healthy but not polled for a while: the daily feed job isn't running
  const stale = feeds.filter(
    (f) =>
      !f.lastError &&
      ((f.lastPolledAt && Date.now() - f.lastPolledAt.getTime() > 3 * DAY) ||
        (!f.lastPolledAt && Date.now() - f.createdAt.getTime() > 2 * DAY)),
  )
  for (const feed of stale) {
    findings.push({
      id: `feed:${feed.id}:stale`,
      sourceType: 'feeds',
      sourceName: `RSS: ${feed.name}`,
      severity: 'warning',
      title: feed.lastPolledAt ? `Not polled since ${ago(feed.lastPolledAt)}` : 'Never polled',
      detail: 'The daily feed job may not be running. Check CRON_SECRET and the Vercel cron logs.',
      fix: { action: 'repoll_feed', label: 'Poll now', params: { feedId: feed.id } },
      href: feedHref(feed),
    })
  }

  const polled = feeds.filter((f) => !f.lastError && f.lastPolledAt && !stale.includes(f))
  return [...findings, ...(await checkQuietFeeds(polled, addresses))]
}

// ---------------------------------------------------------------------------
// Granola
// ---------------------------------------------------------------------------

export async function checkGranola(): Promise<Finding[]> {
  const resolved = await getGranolaApiKey()
  if (!resolved) return []

  const base = { sourceType: 'calls' as const, sourceName: 'Granola', href: '/dashboard/sources#granola' }
  const findings: Finding[] = []

  let folders
  try {
    folders = await listFolders(resolved.key)
  } catch (error) {
    if (error instanceof GranolaApiError && error.status === 401) {
      return [{
        ...base,
        id: 'granola:key-rejected',
        severity: 'error',
        title: 'Granola rejected the API key',
        detail:
          resolved.source === 'settings'
            ? 'The key saved in Distill was revoked or mistyped. Create a new key in Granola and replace it here.'
            : 'GRANOLA_API_KEY was revoked or mistyped. Create a new key in Granola and paste it on the Integrations page, under Linear.',
      }]
    }
    if (error instanceof GranolaApiError && (error.status === 403 || error.status === 404)) {
      return [{
        ...base,
        id: 'granola:no-access',
        severity: 'error',
        title: "This Granola key can't list folders",
        detail: 'API access needs a Business or Enterprise plan, and the key needs the "Personal notes" or "Public notes" scope.',
      }]
    }
    return [{
      ...base,
      id: 'granola:unknown',
      severity: 'error',
      title: 'Could not reach Granola',
      unknownError: message(error),
    }]
  }

  const selected = await getSelectedFolderIds()
  if (selected.length === 0) {
    findings.push({
      ...base,
      id: 'granola:no-folders',
      severity: 'warning',
      title: 'No folders selected, so no call notes are imported',
      detail: 'Switch on the folders with customer conversations.',
    })
    return findings
  }

  const known = new Set(folders.map((f) => f.id.toLowerCase()))
  const missing = selected.filter((id) => !known.has(id.toLowerCase()))
  if (missing.length > 0) {
    findings.push({
      ...base,
      id: 'granola:missing-folders',
      severity: 'warning',
      title: `${missing.length} selected folder${missing.length === 1 ? ' no longer exists' : 's no longer exist'} in Granola`,
      detail: 'They were deleted, or the key lost access. Imports from your other folders are unaffected.',
      fix: { action: 'granola_remove_missing_folders', label: 'Remove from selection', params: { folderIds: missing.join(',') } },
    })
  }

  const state = await getSyncState()
  const live = selected.filter((id) => known.has(id.toLowerCase()))
  const behind = live.filter((id) => {
    const last = state[id] ? new Date(state[id]).getTime() : 0
    return Date.now() - last > 2 * DAY
  })
  const lastResult = await getLastSyncResult()

  if (lastResult && lastResult.errors.length > 0) {
    findings.push({
      ...base,
      id: 'granola:sync-errors',
      severity: 'warning',
      title: `The last sync had ${lastResult.errors.length} error${lastResult.errors.length === 1 ? '' : 's'}`,
      detail: lastResult.errors.slice(0, 3).map(redact).join('\n'),
      fix: { action: 'granola_sync', label: 'Sync again' },
    })
  } else if (behind.length > 0) {
    findings.push({
      ...base,
      id: 'granola:behind',
      severity: 'warning',
      title: `${behind.length} folder${behind.length === 1 ? " hasn't" : "s haven't"} synced in over 2 days`,
      detail: 'The daily Granola job may not be running, or the folder was just switched on.',
      fix: { action: 'granola_sync', label: 'Sync now' },
    })
  }

  return findings
}

// ---------------------------------------------------------------------------
// Email (Resend)
// ---------------------------------------------------------------------------

interface ResendWebhook {
  id: string
  status: string
  endpoint: string
  events: string[]
}

export async function checkEmail(): Promise<Finding[]> {
  const { apiKey, webhookSecret, from } = await getEmailConfig()
  if (!apiKey) return []
  const base = { sourceType: 'email' as const, sourceName: 'Email (Resend)', href: '/dashboard/integrations#email' }
  const findings: Finding[] = []

  if (!from) {
    findings.push({
      ...base,
      id: 'email:no-sender',
      severity: 'error',
      title: "Sign-in codes and the weekly email can't be sent: no sender address is set",
      detail: 'On the Integrations page, under Email, add an address on a domain you have verified in Resend.',
    })
  }

  if (!webhookSecret) {
    findings.push({
      ...base,
      id: 'email:no-secret',
      severity: 'error',
      title: 'No Resend signing secret is set, so incoming email is rejected',
      detail: 'Copy the signing secret from your Resend webhook and add it on the Integrations page, under Email.',
    })
  }

  let hooks: ResendWebhook[]
  try {
    const res = await fetch('https://api.resend.com/webhooks?limit=100', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: 'no-store',
    })
    const body = (await res.json().catch(() => ({}))) as { data?: ResendWebhook[]; name?: string; message?: string }
    if (res.status === 401 && body.name === 'restricted_api_key') {
      findings.push({
        ...base,
        id: 'email:restricted-key',
        severity: 'warning',
        title: "Can't check the inbound webhook: the Resend key is send-only",
        detail: 'Give the key "Full access" in Resend to let the doctor check and repair the webhook.',
      })
      return findings
    }
    if (!res.ok) {
      findings.push({
        ...base,
        id: 'email:api-error',
        severity: 'error',
        title: res.status === 400 || res.status === 401 ? 'Resend rejected the API key' : 'Could not reach Resend',
        unknownError: res.status === 400 || res.status === 401 ? undefined : redact(`HTTP ${res.status}: ${body.message ?? ''}`),
        detail: res.status === 400 || res.status === 401 ? 'The key was deleted or mistyped. Create a new one in Resend → API Keys, then paste it on the Integrations page.' : undefined,
      })
      return findings
    }
    hooks = body.data ?? []
  } catch (error) {
    findings.push({ ...base, id: 'email:unknown', severity: 'error', title: 'Could not reach Resend', unknownError: message(error) })
    return findings
  }

  const ours = hooks.filter((h) => h.endpoint.includes('/api/webhooks/resend'))
  const expected = appUrl()
  if (ours.length === 0) {
    findings.push({
      ...base,
      id: 'email:no-webhook',
      severity: 'error',
      title: 'No Resend webhook sends email to Distill',
      detail: `In Resend → Webhooks, add ${expected ?? 'https://<your-app>'}/api/webhooks/resend with the email.received event, then add its signing secret on the Integrations page.`,
    })
    return findings
  }

  const hook = (expected && ours.find((h) => h.endpoint.startsWith(expected))) || ours[0]
  if (hook.status !== 'enabled') {
    findings.push({
      ...base,
      id: 'email:webhook-disabled',
      severity: 'error',
      title: 'The Resend webhook is disabled, so incoming email is not delivered',
      detail: hook.endpoint,
      fix: { action: 'resend_enable_webhook', label: 'Re-enable webhook', params: { webhookId: hook.id } },
    })
  } else if (!hook.events.includes('email.received')) {
    findings.push({
      ...base,
      id: 'email:webhook-events',
      severity: 'error',
      title: 'The Resend webhook is not subscribed to email.received',
      detail: hook.endpoint,
      fix: { action: 'resend_enable_webhook', label: 'Subscribe to email.received', params: { webhookId: hook.id } },
    })
  } else if (expected && !hook.endpoint.startsWith(expected)) {
    findings.push({
      ...base,
      id: 'email:webhook-host',
      severity: 'warning',
      title: "The Resend webhook points at a different address than this app",
      detail: `Webhook: ${hook.endpoint}\nThis app: ${expected}/api/webhooks/resend`,
    })
  }

  return findings
}

// ---------------------------------------------------------------------------
// Linear
// ---------------------------------------------------------------------------

/** A workspace this quiet for this long usually means deliveries stopped */
const LINEAR_QUIET_DAYS = 14

const LINEAR_API_URL = 'https://api.linear.app/graphql'

async function linearQuery<T>(apiKey: string, query: string, variables?: Record<string, unknown>) {
  const res = await fetch(LINEAR_API_URL, {
    method: 'POST',
    headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    cache: 'no-store',
  })
  const body = (await res.json().catch(() => ({}))) as {
    data?: T | null
    errors?: { message: string; extensions?: { code?: string } }[]
  }
  return { status: res.status, ...body }
}

/** Is Linear still sending? Its webhook is separate from the API key, and Linear can switch it off. */
async function checkLinearDelivery(apiKey: string | null, base: Pick<Finding, 'sourceType' | 'sourceName' | 'href'>): Promise<Finding[]> {
  if (apiKey) {
    // Only workspace admins can read webhooks; without that, fall back to how long it has been quiet
    const { data } = await linearQuery<{ webhooks?: { nodes: { url: string | null; enabled: boolean }[] } }>(
      apiKey,
      '{ webhooks(first: 100) { nodes { url enabled } } }',
    ).catch(() => ({ data: null }))
    if (data?.webhooks) {
      const ours = data.webhooks.nodes.filter((w) => w.url?.includes('/api/webhooks/linear'))
      if (ours.length === 0) {
        return [{
          ...base,
          id: 'linear:no-webhook',
          severity: 'error',
          title: 'No Linear webhook sends activity to Distill',
          detail: `In Linear → Settings → Administration → API, add ${appUrl() ?? 'https://<your-app>'}/api/webhooks/linear, then paste its signing secret on the Integrations page.`,
        }]
      }
      if (!ours.some((w) => w.enabled)) {
        return [{
          ...base,
          id: 'linear:webhook-disabled',
          severity: 'error',
          title: 'The Linear webhook is switched off, so nothing new is imported',
          detail: 'Linear switches a webhook off when deliveries keep failing. Turn it back on in Linear → Settings → Administration → API.',
        }]
      }
    }
  }

  const [row] = await db.select({ last: max(inputs.createdAt) }).from(inputs).where(inArray(inputs.source, LINEAR_SOURCES))
  const last = row?.last ? new Date(row.last) : null
  if (!last || Date.now() - last.getTime() < LINEAR_QUIET_DAYS * DAY) return []
  return [{
    ...base,
    id: 'linear:quiet',
    severity: 'warning',
    title: `Nothing has arrived from Linear for ${Math.floor((Date.now() - last.getTime()) / DAY)} days`,
    detail:
      'Imports come through a webhook, separate from the API key. In Linear → Settings → Administration → API, check that the one for Distill is on, and that its signing secret matches the one on the Integrations page.',
  }]
}

export async function checkLinear(): Promise<Finding[]> {
  const { apiKey, teamId, webhookSecret, intakeEnabled } = await getLinearConfig()
  if (!apiKey) return []
  const base = { sourceType: 'work' as const, sourceName: 'Linear', href: '/dashboard/integrations#linear' }
  const findings: Finding[] = []

  if (intakeEnabled && !webhookSecret) {
    findings.push({
      ...base,
      id: 'linear:no-secret',
      severity: 'error',
      title: 'Linear import is on, but no webhook signing secret is set',
      detail: 'Copy the signing secret from your Linear webhook and add it on the Integrations page, under Linear.',
    })
  }

  let keyWorks = false
  try {
    const body = await linearQuery<{ viewer?: { id: string } | null; team?: { name: string } | null }>(
      apiKey,
      'query($id: String!) { viewer { id } team(id: $id) { id name } }',
      { id: teamId ?? '' },
    )
    const authFailed =
      body.status === 401 || body.errors?.some((e) => /authentication|AUTHENTICATION_ERROR/i.test(`${e.message} ${e.extensions?.code}`))
    keyWorks = !authFailed
    if (authFailed) {
      findings.push({
        ...base,
        id: 'linear:key-rejected',
        severity: 'error',
        title: 'Linear rejected the API key',
        detail: 'Create a new personal API key in Linear → Settings → Account → Security & Access and paste it on the Integrations page, under Linear.',
      })
    } else if (!body.data?.team) {
      findings.push({
        ...base,
        id: 'linear:team',
        severity: 'error',
        title: teamId ? "The Linear team ID doesn't match a team this key can see" : 'No Linear team is set',
        detail: 'Find the team UUID in Linear → Settings → Teams (it is in the URL).',
      })
    }
  } catch (error) {
    findings.push({ ...base, id: 'linear:unknown', severity: 'error', title: 'Could not reach Linear', unknownError: message(error) })
  }

  if (intakeEnabled && webhookSecret) findings.push(...(await checkLinearDelivery(keyWorks ? apiKey : null, base)))

  return findings
}
