// Many publications label each story in their feed by topic. A feed can be
// limited to some of those topics, or told to leave some out. Used by the
// poller and by the form, so nothing here may need the server.

export interface FeedTopics {
  /** only: nothing but these. except: everything but these. */
  mode: 'only' | 'except'
  names: string[]
}

export interface TopicCount {
  name: string
  count: number
}

const MAX_NAMES = 50
const MAX_NAME_CHARS = 100

const key = (name: string) => name.trim().toLowerCase()

/** A story's topics. The parser gives an object for a label that carries attributes. */
export function topicsOf(item: { categories?: unknown[] }): string[] {
  return (item.categories ?? []).flatMap((label) => {
    const text = typeof label === 'string' ? label : (label as { _?: unknown } | null)?._
    return typeof text === 'string' && text.trim() ? [text.replace(/\s+/g, ' ').trim()] : []
  })
}

/** A story without a topic isn't one of "only these", and isn't one to leave out */
export function wantsStory(filter: FeedTopics | null | undefined, topics: string[]): boolean {
  if (!filter) return true
  const chosen = new Set(filter.names.map(key))
  const found = topics.some((topic) => chosen.has(key(topic)))
  return filter.mode === 'only' ? found : !found
}

/** The topics a feed uses, most used first. Spellings that differ only in capitals are one topic. */
export function countTopics(items: { categories?: unknown[] }[]): TopicCount[] {
  const counts = new Map<string, TopicCount>()
  for (const item of items) {
    const once = new Map(topicsOf(item).map((name) => [key(name), name]))
    for (const [id, name] of once) {
      const had = counts.get(id)
      if (had) had.count++
      else counts.set(id, { name, count: 1 })
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** What the form sent: a choice, null for every story, or undefined when it makes no sense */
export function readFeedTopics(value: unknown): FeedTopics | null | undefined {
  if (value === null) return null
  if (typeof value !== 'object') return undefined
  const { mode, names } = value as { mode?: unknown; names?: unknown }
  if ((mode !== 'only' && mode !== 'except') || !Array.isArray(names)) return undefined
  if (!names.every((n): n is string => typeof n === 'string' && n.trim().length > 0 && n.trim().length <= MAX_NAME_CHARS)) return undefined
  const unique = [...new Map(names.map((n) => [key(n), n.trim()])).values()]
  return unique.length > 0 && unique.length <= MAX_NAMES ? { mode, names: unique } : undefined
}

export function describeTopics({ mode, names }: FeedTopics): string {
  return `${mode === 'only' ? 'Only' : 'Everything except'} ${new Intl.ListFormat('en', { type: 'conjunction' }).format(names)}`
}
