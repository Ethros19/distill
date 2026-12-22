import Parser from 'rss-parser'
import { and, count, eq, lt, min } from 'drizzle-orm'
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
import { redact, type Finding } from './types'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const PROBE_TIMEOUT_MS = 8_000
/** Errored feeds probed per run, to stay inside the function time limit */
const MAX_FEED_PROBES = 15

const parser = new Parser()

function message(error: unknown): string {
  return redact(error instanceof Error ? error.message : String(error))
}

function appUrl(): string | null {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, '')
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  return null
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
  | { kind: 'moved'; url: string }
  | { kind: 'discovered'; url: string }
  | { kind: 'gone'; status: number }
  | { kind: 'transient'; reason: string }
  | { kind: 'not_feed' }
  | { kind: 'unknown'; error: string }

async function fetchText(url: string): Promise<{ status: number; finalUrl: string; type: string; body: string }> {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    headers: { 'User-Agent': 'Distill source doctor (+https://github.com/Ethros19/distill)', Accept: '*/*' },
    cache: 'no-store',
  })
  return { status: res.status, finalUrl: res.url || url, type: res.headers.get('content-type') ?? '', body: await res.text() }
}

async function isFeed(body: string): Promise<boolean> {
  try {
    const feed = await parser.parseString(body)
    return Array.isArray(feed.items)
  } catch {
    return false
  }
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

export async function probeFeed(url: string): Promise<Probe> {
  let res
  try {
    res = await fetchText(url)
  } catch (error) {
    const msg = message(error)
    if (/timeout|aborted|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed/i.test(msg)) return { kind: 'transient', reason: msg }
    return { kind: 'unknown', error: msg }
  }

  if (res.status === 404 || res.status === 410) return { kind: 'gone', status: res.status }
  if (res.status === 429 || res.status >= 500) return { kind: 'transient', reason: `HTTP ${res.status}` }
  if (res.status >= 400) return { kind: 'unknown', error: `HTTP ${res.status} from ${new URL(res.finalUrl).host}` }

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
  return { kind: 'not_feed' }
}

function feedFinding(feed: FeedSource, probe: Probe): Finding | null {
  const base = {
    sourceType: 'feeds' as const,
    sourceName: `RSS: ${feed.name}`,
    href: '/dashboard/sources#feeds',
  }
  switch (probe.kind) {
    case 'ok':
      return {
        ...base,
        id: `feed:${feed.id}:recovered`,
        severity: 'warning',
        title: 'Last poll failed, but the feed works now',
        detail: feed.lastError ? `Last error: ${redact(feed.lastError)}` : undefined,
        fix: { action: 'repoll_feed', label: 'Poll again', params: { feedId: feed.id } },
      }
    case 'moved':
    case 'discovered':
      return {
        ...base,
        id: `feed:${feed.id}:moved`,
        severity: 'error',
        title: probe.kind === 'moved' ? 'The feed has moved' : 'This address is a web page; found its feed',
        detail: `Current: ${feed.url}\nWorking feed: ${probe.url}`,
        fix: { action: 'update_feed_url', label: 'Use the new address', params: { feedId: feed.id, url: probe.url } },
      }
    case 'gone':
      return {
        ...base,
        id: `feed:${feed.id}:gone`,
        severity: 'error',
        title: `The feed no longer exists (HTTP ${probe.status})`,
        detail: `${feed.url}\nCheck the site for a new feed address, or turn this source off.`,
        fix: { action: 'disable_feed', label: 'Turn off', params: { feedId: feed.id } },
      }
    case 'transient':
      return {
        ...base,
        id: `feed:${feed.id}:transient`,
        severity: 'warning',
        title: 'The feed site is temporarily unreachable',
        detail: probe.reason,
        fix: { action: 'repoll_feed', label: 'Poll again', params: { feedId: feed.id } },
      }
    case 'not_feed':
      return {
        ...base,
        id: `feed:${feed.id}:not-feed`,
        severity: 'error',
        title: "This address doesn't return an RSS or Atom feed",
        detail: `${feed.url}\nNo feed link was found on the page either. Edit the source with the site's feed address.`,
      }
    case 'unknown':
      return {
        ...base,
        id: `feed:${feed.id}:unknown`,
        severity: 'error',
        title: 'The feed fails with an error the doctor does not recognise',
        unknownError: probe.error,
        fix: { action: 'repoll_feed', label: 'Poll again', params: { feedId: feed.id } },
      }
  }
}

export async function checkFeeds(): Promise<Finding[]> {
  const feeds = await db.select().from(feedSources).where(eq(feedSources.enabled, true))
  const findings: Finding[] = []

  const errored = feeds.filter((f) => f.lastError).slice(0, MAX_FEED_PROBES)
  const probes = await Promise.all(errored.map((f) => probeFeed(f.url)))
  errored.forEach((feed, i) => {
    const finding = feedFinding(feed, probes[i])
    if (finding) findings.push(finding)
  })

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
      href: '/dashboard/sources#feeds',
    })
  }

  return findings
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
            : 'GRANOLA_API_KEY was revoked or mistyped. Create a new key in Granola and update it in Vercel.',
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
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return []
  const base = { sourceType: 'email' as const, sourceName: 'Email (Resend)', href: '/dashboard/sources#email' }
  const findings: Finding[] = []

  if (!process.env.RESEND_WEBHOOK_SECRET) {
    findings.push({
      ...base,
      id: 'email:no-secret',
      severity: 'error',
      title: 'RESEND_WEBHOOK_SECRET is not set, so incoming email is rejected',
      detail: "Copy the signing secret from your Resend webhook and add it as RESEND_WEBHOOK_SECRET in Vercel.",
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
        detail: 'Give RESEND_API_KEY "Full access" in Resend to let the doctor check and repair the webhook.',
      })
      return findings
    }
    if (!res.ok) {
      findings.push({
        ...base,
        id: 'email:api-error',
        severity: 'error',
        title: res.status === 400 || res.status === 401 ? 'Resend rejected RESEND_API_KEY' : 'Could not reach Resend',
        unknownError: res.status === 400 || res.status === 401 ? undefined : redact(`HTTP ${res.status}: ${body.message ?? ''}`),
        detail: res.status === 400 || res.status === 401 ? 'The key was deleted or mistyped. Create a new one in Resend → API Keys.' : undefined,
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
      detail: `In Resend → Webhooks, add ${expected ?? 'https://<your-app>'}/api/webhooks/resend with the email.received event, then copy its signing secret into RESEND_WEBHOOK_SECRET.`,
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

export async function checkLinear(): Promise<Finding[]> {
  const apiKey = process.env.LINEAR_API_KEY
  const teamId = process.env.LINEAR_TEAM_ID
  if (!apiKey) return []
  const base = { sourceType: 'work' as const, sourceName: 'Linear', href: '/dashboard/sources#linear' }
  const findings: Finding[] = []

  if (process.env.LINEAR_INTAKE_ENABLED === 'true' && !process.env.LINEAR_WEBHOOK_SECRET) {
    findings.push({
      ...base,
      id: 'linear:no-secret',
      severity: 'error',
      title: 'Linear intake is on, but LINEAR_WEBHOOK_SECRET is not set',
      detail: 'Copy the signing secret from your Linear webhook into LINEAR_WEBHOOK_SECRET.',
    })
  }

  try {
    const res = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query($id: String!) { viewer { id } team(id: $id) { id name } }',
        variables: { id: teamId ?? '' },
      }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: 'no-store',
    })
    const body = (await res.json().catch(() => ({}))) as {
      data?: { viewer?: { id: string } | null; team?: { name: string } | null }
      errors?: { message: string; extensions?: { code?: string } }[]
    }
    const authFailed =
      res.status === 401 || body.errors?.some((e) => /authentication|AUTHENTICATION_ERROR/i.test(`${e.message} ${e.extensions?.code}`))
    if (authFailed) {
      findings.push({
        ...base,
        id: 'linear:key-rejected',
        severity: 'error',
        title: 'Linear rejected LINEAR_API_KEY',
        detail: 'Create a new personal API key in Linear → Settings → API and update it in Vercel.',
      })
    } else if (!body.data?.team) {
      findings.push({
        ...base,
        id: 'linear:team',
        severity: 'error',
        title: teamId ? "LINEAR_TEAM_ID doesn't match a team this key can see" : 'LINEAR_TEAM_ID is not set',
        detail: 'Find the team UUID in Linear → Settings → Teams (it is in the URL).',
      })
    }
  } catch (error) {
    findings.push({ ...base, id: 'linear:unknown', severity: 'error', title: 'Could not reach Linear', unknownError: message(error) })
  }

  return findings
}
