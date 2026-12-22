import crypto from 'crypto'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, settings } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { resolveAccountLink } from '@/lib/account-impact'
import { getSecretSetting } from '@/lib/secrets'

// Granola public API — https://docs.granola.ai
const GRANOLA_API_URL = 'https://public-api.granola.ai/v1'
const REQUEST_TIMEOUT_MS = 15_000

/** Input source written by the Granola sync */
export const GRANOLA_SOURCE = 'granola'

/** settings key holding a JSON map of folder ID → time its last complete sync started */
const SYNC_STATE_KEY = 'granola_sync_state'

/** settings key holding the outcome of the last sync run */
const LAST_RESULT_KEY = 'granola_last_result'

/** First sync looks this far back when GRANOLA_LOOKBACK_DAYS is not set */
const DEFAULT_LOOKBACK_DAYS = 14

/** Notes fetched in full per run; the rest are picked up by the next run */
const MAX_NOTES_PER_SYNC = 40

/** Same cap as the paste intake */
const MAX_CONTENT_CHARS = 10_000

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export type GranolaKeySource = 'settings' | 'env'

/** The key saved (encrypted) in Distill wins over GRANOLA_API_KEY. */
export async function getGranolaApiKey(): Promise<{ key: string; source: GranolaKeySource } | null> {
  const stored = await getSecretSetting('api_key_granola')
  if (stored) return { key: stored, source: 'settings' }
  const env = process.env.GRANOLA_API_KEY?.trim()
  return env ? { key: env, source: 'env' } : null
}

export async function isGranolaConfigured(): Promise<boolean> {
  return (await getGranolaApiKey()) !== null
}

export const FOLDER_ID_PATTERN = /^fol_[a-zA-Z0-9]{14}$/i

/** settings key holding the JSON array of folder IDs to import from */
const FOLDERS_KEY = 'granola_folder_ids'

/**
 * Folder IDs from GRANOLA_FOLDER_IDS (comma-separated), used until folders
 * are chosen on the Sources page.
 */
function envFolderIds(): string[] {
  return (process.env.GRANOLA_FOLDER_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => FOLDER_ID_PATTERN.test(s))
}

function lookbackDays(): number {
  const n = Number(process.env.GRANOLA_LOOKBACK_DAYS)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LOOKBACK_DAYS
}

// ---------------------------------------------------------------------------
// API types (subset of the documented response)
// ---------------------------------------------------------------------------

interface GranolaUser {
  name: string | null
  email: string
}

interface GranolaNoteSummary {
  id: string
  title: string | null
  owner: GranolaUser
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface GranolaFolder {
  id: string
  name: string
  parent_folder_id: string | null
}

interface ListFoldersResponse {
  folders: GranolaFolder[]
  hasMore: boolean
  cursor: string | null
}

interface ListNotesResponse {
  notes: GranolaNoteSummary[]
  hasMore: boolean
  cursor: string | null
}

export interface GranolaNote extends GranolaNoteSummary {
  web_url: string
  summary_text: string
  summary_markdown: string | null
  private_notes_markdown: string | null
  private_notes_text: string | null
  attendees: GranolaUser[]
  calendar_event: {
    event_title: string | null
    invitees: { email: string }[]
    scheduled_start_time: string | null
  } | null
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export class GranolaApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'GranolaApiError'
  }
}

async function granolaFetch<T>(
  apiKey: string,
  path: string,
  params?: Record<string, string | undefined>,
): Promise<T> {
  const url = new URL(`${GRANOLA_API_URL}${path}`)
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined) url.searchParams.set(k, v)
  }

  // One retry on 429 (limit: 5 req/s sustained, burst of 25)
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (res.status === 429 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 1_500))
      continue
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new GranolaApiError(`Granola API ${res.status} on ${path}: ${body.slice(0, 200)}`, res.status)
    }
    return (await res.json()) as T
  }
  throw new GranolaApiError(`Granola API rate limited on ${path}`, 429)
}

/** Every folder the API key can read, ordered by name. */
export async function listFolders(apiKey: string): Promise<GranolaFolder[]> {
  const folders: GranolaFolder[] = []
  let cursor: string | undefined
  do {
    const page = await granolaFetch<ListFoldersResponse>(apiKey, '/folders', { page_size: '30', cursor })
    folders.push(...page.folders)
    cursor = page.hasMore && page.cursor ? page.cursor : undefined
  } while (cursor)
  return folders
}

async function listNotesSince(apiKey: string, since: Date, folderId: string): Promise<GranolaNoteSummary[]> {
  const notes: GranolaNoteSummary[] = []
  let cursor: string | undefined
  // A summary generated after the note was created bumps updated_at, so
  // filter on that rather than created_at to catch late summaries.
  do {
    const page = await granolaFetch<ListNotesResponse>(apiKey, '/notes', {
      updated_after: since.toISOString(),
      folder_id: folderId,
      page_size: '30',
      cursor,
    })
    notes.push(...page.notes)
    cursor = page.hasMore && page.cursor ? page.cursor : undefined
  } while (cursor)
  return notes.filter((n) => !n.deleted_at)
}

function getNote(apiKey: string, id: string): Promise<GranolaNote> {
  return granolaFetch<GranolaNote>(apiKey, `/notes/${encodeURIComponent(id)}`)
}

// ---------------------------------------------------------------------------
// Note → input
// ---------------------------------------------------------------------------

/** Dedup key: one input per Granola note, whatever later edits change. */
export function granolaContentHash(noteId: string): string {
  return crypto.createHash('sha256').update(`granola:${noteId.toLowerCase()}`).digest('hex')
}

function domainOf(email: string): string {
  return email.split('@')[1]?.toLowerCase() ?? ''
}

/**
 * The person the call was with: the first attendee or invitee outside the
 * note owner's email domain, so account matching links the call to the
 * customer. Falls back to the channel name for internal calls.
 */
export function pickContributor(note: GranolaNote): string {
  const ownDomain = domainOf(note.owner.email)
  const people = [
    ...note.attendees.map((a) => a.email),
    ...(note.calendar_event?.invitees ?? []).map((i) => i.email),
  ]
  const external = people.find((email) => email && domainOf(email) && domainOf(email) !== ownDomain)
  return external ?? GRANOLA_SOURCE
}

export function buildCallContent(note: GranolaNote): string {
  const title = note.title || note.calendar_event?.event_title || 'Untitled call'
  const when = note.calendar_event?.scheduled_start_time ?? note.created_at
  const attendees = note.attendees
    .map((a) => (a.name ? `${a.name} <${a.email}>` : a.email))
    .join(', ')

  const header = [
    `Call notes: ${title}`,
    `Date: ${when.slice(0, 10)}`,
    attendees && `Attendees: ${attendees}`,
    `Granola: ${note.web_url}`,
  ]
    .filter(Boolean)
    .join('\n')

  const summary = (note.summary_markdown || note.summary_text || '').trim()
  const privateNotes = (note.private_notes_markdown || note.private_notes_text || '').trim()

  let content = `${header}\n\n${summary}`
  if (privateNotes) content += `\n\nMy notes:\n${privateNotes}`

  if (content.length > MAX_CONTENT_CHARS) {
    content = content.slice(0, MAX_CONTENT_CHARS - 20).trimEnd() + '\n\n[truncated]'
  }
  return content
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Folder selection (Sources → Granola)
// ---------------------------------------------------------------------------

async function readSetting(key: string): Promise<string | null> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) })
  return row?.value ?? null
}

async function writeSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

/**
 * Folders to import from. Once chosen on the Sources page, that list wins (even if
 * empty); until then GRANOLA_FOLDER_IDS is used. Nothing selected means
 * nothing is imported, so internal meetings never slip in by default.
 */
export async function getSelectedFolderIds(): Promise<string[]> {
  const raw = await readSetting(FOLDERS_KEY)
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string' && FOLDER_ID_PATTERN.test(v))
      }
    } catch {
      // fall through to env
    }
  }
  return envFolderIds()
}

export async function saveSelectedFolderIds(ids: string[]): Promise<string[]> {
  const seen = new Set<string>()
  const clean = ids.filter((id) => {
    if (!FOLDER_ID_PATTERN.test(id) || seen.has(id.toLowerCase())) return false
    seen.add(id.toLowerCase())
    return true
  })
  await writeSetting(FOLDERS_KEY, JSON.stringify(clean))
  return clean
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export interface GranolaSyncResult {
  folders: number
  scanned: number
  imported: number
  skipped: number
  errors: string[]
  /** True when more new notes remain than one run handles */
  more: boolean
}

type SyncState = Record<string, string>

export interface GranolaLastResult {
  at: string
  imported: number
  errors: string[]
}

export async function getLastSyncResult(): Promise<GranolaLastResult | null> {
  const raw = await readSetting(LAST_RESULT_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as GranolaLastResult
  } catch {
    return null
  }
}

export async function getSyncState(): Promise<SyncState> {
  const raw = await readSetting(SYNC_STATE_KEY)
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as SyncState) : {}
  } catch {
    return {}
  }
}

/** Where a folder's sync window starts; a newly selected folder looks back GRANOLA_LOOKBACK_DAYS. */
function folderSince(state: SyncState, folderId: string): Date {
  const parsed = state[folderId] ? new Date(state[folderId]) : null
  if (parsed && !Number.isNaN(parsed.getTime())) return parsed
  return new Date(Date.now() - lookbackDays() * 24 * 60 * 60 * 1000)
}

/**
 * Import Granola call notes from the selected folders as inputs.
 * Each note becomes one input (source 'granola'), deduped by note ID across
 * folders and runs, and is structured before the function returns so
 * serverless runs don't drop it.
 */
export async function syncGranolaNotes(): Promise<GranolaSyncResult> {
  const startedAt = new Date()
  const folderIds = await getSelectedFolderIds()
  const result: GranolaSyncResult = {
    folders: folderIds.length,
    scanned: 0,
    imported: 0,
    skipped: 0,
    errors: [],
    more: false,
  }
  if (folderIds.length === 0) return result

  const resolved = await getGranolaApiKey()
  if (!resolved) throw new Error('Granola is not connected: add an API key on the Sources page or set GRANOLA_API_KEY')
  const apiKey = resolved.key

  const state = await getSyncState()

  // Collect notes per folder; a note in several folders is handled once
  const listed = new Map<string, GranolaNoteSummary>()
  const folderNotes = new Map<string, string[]>()
  const failedFolders = new Set<string>()
  for (const folderId of folderIds) {
    try {
      const notes = await listNotesSince(apiKey, folderSince(state, folderId), folderId)
      folderNotes.set(folderId, notes.map((n) => n.id.toLowerCase()))
      for (const n of notes) listed.set(n.id.toLowerCase(), n)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Granola folder ${folderId} listing failed:`, message)
      result.errors.push(`${folderId}: ${message}`)
      failedFolders.add(folderId)
    }
  }
  result.scanned = listed.size

  // Drop notes already imported
  const pending = new Map([...listed.values()].map((n) => [granolaContentHash(n.id), n]))
  if (pending.size > 0) {
    const existing = await db
      .select({ contentHash: inputs.contentHash })
      .from(inputs)
      .where(inArray(inputs.contentHash, [...pending.keys()]))
    for (const row of existing) {
      if (row.contentHash) pending.delete(row.contentHash)
    }
  }
  result.skipped = listed.size - pending.size

  const toImport = [...pending.entries()].slice(0, MAX_NOTES_PER_SYNC)
  result.more = pending.size > toImport.length
  const unfinished = new Set(
    [...pending.entries()].slice(MAX_NOTES_PER_SYNC).map(([, n]) => n.id.toLowerCase()),
  )

  const provider = toImport.length > 0 ? await getLLMProviderAsync() : null
  const structuring: Promise<void>[] = []

  for (const [contentHash, summary] of toImport) {
    try {
      const note = await getNote(apiKey, summary.id)
      const content = buildCallContent(note)
      const contributor = pickContributor(note)
      const accountLink = await resolveAccountLink(contributor)
      const when = note.calendar_event?.scheduled_start_time ?? note.created_at

      const [row] = await db
        .insert(inputs)
        .values({
          source: GRANOLA_SOURCE,
          contributor,
          rawContent: content,
          contentHash,
          status: 'unprocessed',
          publishedAt: new Date(when),
          ...accountLink,
        })
        .onConflictDoNothing({ target: inputs.contentHash })
        .returning({ id: inputs.id })

      if (!row) {
        result.skipped++
        continue
      }
      result.imported++

      structuring.push(
        structureInput(content, GRANOLA_SOURCE, contributor, provider!)
          .then(async (structured) => {
            await db
              .update(inputs)
              .set({
                summary: structured.summary,
                type: structured.type,
                themes: structured.themes,
                urgency: structured.urgency,
                confidence: structured.confidence,
                isFeedback: structured.is_feedback,
                stream: structured.stream ?? null,
                status: 'processed',
              })
              .where(eq(inputs.id, row.id))
          })
          .catch((error) => {
            // Left 'unprocessed'; the daily cron retries it
            console.error(`Granola structuring failed for input ${row.id}:`, error)
          }),
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`Granola import failed for note ${summary.id}:`, message)
      result.errors.push(`${summary.id}: ${message}`)
      unfinished.add(summary.id.toLowerCase())
    }
  }

  await Promise.all(structuring)

  // Move a folder's window forward only once every note in it is imported,
  // so a failed or capped run is picked up again next time (dedup makes that
  // safe). Folders no longer selected are dropped from the state.
  const nextState: SyncState = {}
  for (const folderId of folderIds) {
    const done =
      !failedFolders.has(folderId) &&
      !(folderNotes.get(folderId) ?? []).some((id) => unfinished.has(id))
    if (done) nextState[folderId] = startedAt.toISOString()
    else if (state[folderId]) nextState[folderId] = state[folderId]
  }
  await writeSetting(SYNC_STATE_KEY, JSON.stringify(nextState))
  await writeSetting(
    LAST_RESULT_KEY,
    JSON.stringify({ at: startedAt.toISOString(), imported: result.imported, errors: result.errors.slice(0, 10) }),
  )

  return result
}
