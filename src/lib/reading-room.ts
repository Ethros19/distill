import { MAX_READ_CHARS } from './llm/provider'
import { marketText } from './llm/overview-prompt'
import type { SynthesisInput } from './llm/types'

/**
 * Everything, unless it is more than the AI can take in at once. Then each
 * topic gives its most urgent items in turn, so a flood in one can't push the
 * others out. Items must come most urgent first.
 */
export function fitToRead(items: SynthesisInput[], max = MAX_READ_CHARS): SynthesisInput[] {
  const size = new Map(items.map((i) => [i.id, marketText(i).length]))
  if ([...size.values()].reduce((a, b) => a + b, 0) <= max) return items

  const topics = new Map<string, SynthesisInput[]>()
  for (const item of items) topics.set(item.stream ?? '', [...(topics.get(item.stream ?? '') ?? []), item])
  const taken = new Set<string>()
  let left = max
  for (let turn = 0; [...topics.values()].some((list) => turn < list.length); turn++) {
    for (const list of topics.values()) {
      const item = list[turn]
      // One that doesn't fit is passed over, since a shorter one still may
      if (!item || size.get(item.id)! > left) continue
      taken.add(item.id)
      left -= size.get(item.id)!
    }
  }
  console.warn(`[synthesis] too much to read at once: left out ${items.length - taken.size} of ${items.length} items`)
  return items.filter((i) => taken.has(i.id))
}
