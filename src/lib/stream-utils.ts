import type { StreamConfig } from '../../distill.config'

// Pure helpers over a workspace's streams. Safe in client components: load the
// streams with getStreams() on the server, or useStreams() in the browser.

export type { StreamConfig }

const FALLBACK_HEX = '#888888'

/** Get hex color for a stream, with fallback */
export function hexFromStreams(streams: StreamConfig[], id: string | null | undefined): string {
  return streams.find((s) => s.id === id)?.hex ?? FALLBACK_HEX
}

/** Label for a stream. Falls back to the id, so inputs from a removed stream stay readable */
export function labelFromStreams(streams: StreamConfig[], id: string | null | undefined): string {
  if (!id) return 'Untagged'
  return streams.find((s) => s.id === id)?.label ?? id
}

export function streamBadgeStyle(streams: StreamConfig[], id: string | null): { backgroundColor?: string; color?: string } {
  if (!id) return {}
  const hex = hexFromStreams(streams, id)
  return { backgroundColor: `${hex}1A`, color: hex }
}

/** Look up the stream a feed category belongs to */
export function categoryToStream(streams: StreamConfig[], category: string | null | undefined): string | null {
  if (!category) return null
  return streams.find((s) => s.categories?.includes(category))?.id ?? null
}

/** Derive all stream lookup maps from a config array */
export function deriveStreamMaps(streams: StreamConfig[]) {
  return {
    values: streams.map((s) => s.id),
    labels: Object.fromEntries(streams.map((s) => [s.id, s.label])) as Record<string, string>,
    categoryMap: Object.fromEntries(
      streams.flatMap((s) => (s.categories ?? []).map((cat) => [cat, s.id])),
    ) as Record<string, string>,
  }
}
