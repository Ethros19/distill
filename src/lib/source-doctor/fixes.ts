import { getEmailConfig } from '@/lib/integration-config'
import { and, asc, eq, ne } from 'drizzle-orm'
import { db } from '@/lib/db'
import { feedSources, inputs } from '@/lib/schema'
import { pollAndRecord, removeFeed } from '@/lib/feed-poller'
import { describeFeedError } from '@/lib/feed-errors'
import { structureNow } from '@/lib/structure-later'
import {
  FOLDER_ID_PATTERN,
  getSelectedFolderIds,
  saveSelectedFolderIds,
  syncGranolaNotes,
} from '@/lib/granola'
import { SECRET_SETTING_KEYS, deleteSecretSetting, type SecretSettingKey } from '@/lib/secrets'
import { getKeptQuiet, getLeftOff, saveKeptQuiet, saveLeftOff } from './left-off'
import { disableFeedFix, redact, removeFeedFix, type FixAction, type FixResult } from './types'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_RETRY_INPUTS = 25

export class FixError extends Error {}

function need(params: Record<string, string> | undefined, key: string, pattern?: RegExp): string {
  const value = params?.[key]
  if (!value || (pattern && !pattern.test(value))) throw new FixError(`Missing or invalid ${key}`)
  return value
}

async function retryUnprocessed(): Promise<FixResult> {
  const pending = await db
    .select()
    .from(inputs)
    .where(eq(inputs.status, 'unprocessed'))
    .orderBy(asc(inputs.createdAt))
    .limit(MAX_RETRY_INPUTS)
  if (pending.length === 0) return { ok: true, message: 'Nothing waiting' }

  const { done, failed, lastError } = await structureNow(
    pending.map((r) => ({ id: r.id, content: r.rawContent, source: r.source, contributor: r.contributor, keepStream: r.stream !== null })),
  )
  return {
    ok: failed === 0,
    message: `Structured ${done} of ${pending.length}${failed ? `; ${failed} failed (${redact(lastError ?? 'unknown error')})` : ''}`,
  }
}

async function loadFeed(feedId: string) {
  const feed = await db.query.feedSources.findFirst({ where: eq(feedSources.id, feedId) })
  if (!feed) throw new FixError('Feed not found')
  return feed
}

async function repollFeed(feedId: string): Promise<FixResult> {
  const feed = await loadFeed(feedId)
  const result = await pollAndRecord(feed)
  if (result.ok) return { ok: true, message: `Polled: ${result.newItems} new item${result.newItems === 1 ? '' : 's'}` }

  const { summary, advice } = describeFeedError(result.error, feed)
  return {
    ok: false,
    message: `Still not working. ${summary} ${advice}`,
    next: [disableFeedFix(feedId), removeFeedFix(feedId, feed.name)],
  }
}

async function updateFeedUrl(feedId: string, url: string): Promise<FixResult> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new FixError('Invalid URL')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new FixError('Invalid URL')

  const clash = await db.query.feedSources.findFirst({
    where: and(eq(feedSources.url, url), ne(feedSources.id, feedId)),
  })
  if (clash) {
    return { ok: false, message: `Another source ("${clash.name}") already uses that address. Turn this one off instead.` }
  }

  await loadFeed(feedId)
  await db.update(feedSources).set({ url, lastError: null }).where(eq(feedSources.id, feedId))
  const polled = await repollFeed(feedId)
  return { ...polled, message: `Address updated. ${polled.message}` }
}

/** Turned on only if it works, so it can't go straight back to being a problem */
async function enableFeed(feedId: string): Promise<FixResult> {
  const feed = await loadFeed(feedId)
  const result = await pollAndRecord(feed)
  if (!result.ok) {
    const { summary, advice } = describeFeedError(result.error, feed)
    return { ok: false, message: `Left off, because it stopped working. ${summary} ${advice}` }
  }
  await db.update(feedSources).set({ enabled: true }).where(eq(feedSources.id, feedId))
  return { ok: true, message: `Turned on. ${result.newItems} new item${result.newItems === 1 ? '' : 's'}` }
}

async function keepFeedOff(feedId: string): Promise<FixResult> {
  await loadFeed(feedId)
  await saveLeftOff([...(await getLeftOff()), feedId])
  return { ok: true, message: "Left off. You won't be asked about it again." }
}

async function keepQuietFeed(feedId: string): Promise<FixResult> {
  await loadFeed(feedId)
  await saveKeptQuiet([...(await getKeptQuiet()), feedId])
  return { ok: true, message: "Kept. You won't be asked again unless it publishes and then goes quiet once more." }
}

async function disableFeed(feedId: string): Promise<FixResult> {
  await loadFeed(feedId)
  await db.update(feedSources).set({ enabled: false }).where(eq(feedSources.id, feedId))
  return { ok: true, message: 'Turned off' }
}

async function removeDeadFeed(feedId: string): Promise<FixResult> {
  await loadFeed(feedId)
  const kept = await removeFeed(feedId)
  return { ok: true, message: kept > 0 ? `Removed. Its ${kept.toLocaleString()} past items were kept.` : 'Removed.' }
}

async function granolaSync(): Promise<FixResult> {
  const r = await syncGranolaNotes()
  if (r.folders === 0) return { ok: false, message: 'No folders selected' }
  return {
    ok: r.errors.length === 0,
    message: `Imported ${r.imported} call${r.imported === 1 ? '' : 's'}${r.errors.length ? `; ${r.errors.length} error(s)` : ''}${r.more ? '; more waiting' : ''}`,
  }
}

async function removeMissingFolders(folderIds: string): Promise<FixResult> {
  const drop = new Set(folderIds.split(',').filter((id) => FOLDER_ID_PATTERN.test(id)).map((id) => id.toLowerCase()))
  if (drop.size === 0) throw new FixError('Missing or invalid folderIds')
  const current = await getSelectedFolderIds()
  const kept = await saveSelectedFolderIds(current.filter((id) => !drop.has(id.toLowerCase())))
  return { ok: true, message: `Removed ${current.length - kept.length} folder(s) from the selection` }
}

async function enableResendWebhook(webhookId: string): Promise<FixResult> {
  const { apiKey } = await getEmailConfig()
  if (!apiKey) throw new FixError('No Resend API key is set')
  const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }
  const id = encodeURIComponent(webhookId)

  const current = await fetch(`https://api.resend.com/webhooks/${id}`, { headers, cache: 'no-store' })
  if (!current.ok) return { ok: false, message: `Resend returned ${current.status} reading the webhook` }
  const hook = (await current.json()) as { events?: string[] }
  const events = [...new Set([...(hook.events ?? []), 'email.received'])]

  const res = await fetch(`https://api.resend.com/webhooks/${id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'enabled', events }),
  })
  return res.ok
    ? { ok: true, message: 'Webhook enabled and subscribed to email.received' }
    : { ok: false, message: `Resend returned ${res.status} updating the webhook` }
}

async function removeUndecryptableSecret(key: string): Promise<FixResult> {
  if (!(SECRET_SETTING_KEYS as readonly string[]).includes(key)) throw new FixError('Unknown key')
  await deleteSecretSetting(key as SecretSettingKey)
  return { ok: true, message: 'Removed. Enter the key again, or rely on the environment variable.' }
}

export async function applyFix(action: FixAction, params?: Record<string, string>): Promise<FixResult> {
  switch (action) {
    case 'retry_unprocessed':
      return retryUnprocessed()
    case 'repoll_feed':
      return repollFeed(need(params, 'feedId', UUID))
    case 'update_feed_url':
      return updateFeedUrl(need(params, 'feedId', UUID), need(params, 'url'))
    case 'enable_feed':
      return enableFeed(need(params, 'feedId', UUID))
    case 'keep_feed_off':
      return keepFeedOff(need(params, 'feedId', UUID))
    case 'keep_quiet_feed':
      return keepQuietFeed(need(params, 'feedId', UUID))
    case 'disable_feed':
      return disableFeed(need(params, 'feedId', UUID))
    case 'remove_feed':
      return removeDeadFeed(need(params, 'feedId', UUID))
    case 'granola_sync':
      return granolaSync()
    case 'granola_remove_missing_folders':
      return removeMissingFolders(need(params, 'folderIds'))
    case 'resend_enable_webhook':
      return enableResendWebhook(need(params, 'webhookId', /^[A-Za-z0-9-]{8,64}$/))
    case 'remove_undecryptable_secret':
      return removeUndecryptableSecret(need(params, 'key'))
    default:
      throw new FixError('Unknown fix')
  }
}
