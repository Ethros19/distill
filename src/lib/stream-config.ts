import { cache } from 'react'
import { db } from './db'
import { settings } from './schema'
import { eq } from 'drizzle-orm'
import { streams as defaultStreams, type StreamConfig } from '../../distill.config'

export type { StreamConfig }
export { deriveStreamMaps, hexFromStreams } from './stream-utils'

const SETTINGS_KEY = 'stream_config'

/**
 * The workspace's streams: the ones saved in Settings, or the starter set in
 * distill.config.ts until some are saved. Everything that labels, colours or
 * classifies by stream goes through here. A database failure is thrown, not
 * hidden, so inputs are never sorted into the wrong company's streams.
 * Uses React cache() to deduplicate within a single server request.
 */
export const getStreams = cache(async (): Promise<StreamConfig[]> => {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, SETTINGS_KEY))
  if (row?.value) {
    try {
      const parsed: unknown = JSON.parse(row.value)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as StreamConfig[]
    } catch {
      console.error('[streams] saved stream_config is not valid JSON; using the starter streams')
    }
  }
  return defaultStreams
})

/**
 * Save stream config to the database.
 */
export async function saveStreams(streams: StreamConfig[]): Promise<void> {
  const value = JSON.stringify(streams)
  await db
    .insert(settings)
    .values({ key: SETTINGS_KEY, value })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, updatedAt: new Date() },
    })
}
