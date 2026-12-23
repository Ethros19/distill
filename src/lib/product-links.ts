/** Pages on the web that show what the product does. Safe to import in the browser. */

export const PRODUCT_LINKS = 'product_links'
export const LINKS_MAX = 50

export interface ProductLink {
  /** An area or a feature, as liveTopics names them */
  name: string
  url: string
  /** The last check found that the page has moved or gone */
  gone?: boolean
  /** A picture of the feature, by the id it was saved under */
  picture?: string
}

export function readLinks(saved: string | undefined): ProductLink[] {
  try {
    const list = JSON.parse(saved ?? '[]')
    return Array.isArray(list) ? list.filter((l) => typeof l?.name === 'string' && typeof l?.url === 'string') : []
  } catch {
    console.error('[product-links] saved links are not valid JSON; ignoring them')
    return []
  }
}

const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
export const sameTopic = (a: string, b: string) => plain(a) === plain(b)

/** The page for a feature itself if there is one, or else for its area */
export function linkFor(features: string[], links: ProductLink[]): ProductLink | undefined {
  const usable = links.filter((l) => !l.gone)
  return usable.find((l) => features.some((f) => sameTopic(f, l.name))) ?? usable.find((l) => features.some((f) => plain(f).startsWith(`${plain(l.name)}: `)))
}
