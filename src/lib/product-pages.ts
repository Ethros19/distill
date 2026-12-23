import { eq } from 'drizzle-orm'
import { db } from './db'
import type { Newsletter } from './overview'
import { PRODUCT_LINKS, linkFor, readLinks, type ProductLink } from './product-links'
import { settings } from './schema'
import { parseWebsite } from './website-scan'

/** The approved product pages. Drafts take their links from here, never from the AI. */

export async function getProductLinks(): Promise<ProductLink[]> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, PRODUCT_LINKS))
  return readLinks(row?.value)
}

/**
 * 'gone' only when the site says so. A site that is down for a moment is
 * 'down', and one that turns automated visitors away counts as working.
 */
export async function checkPage(address: string): Promise<'ok' | 'gone' | 'down'> {
  try {
    const url = parseWebsite(address)
    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Distill/1.0)', Accept: 'text/html' },
      signal: AbortSignal.timeout(6_000),
    })
    await res.body?.cancel()
    if (res.status === 404 || res.status === 410) return 'gone'
    if (res.status >= 500) return 'down'
    // Many sites send a removed page to the front page
    return url.pathname !== '/' && new URL(res.url || url).pathname === '/' ? 'gone' : 'ok'
  } catch {
    return 'down'
  }
}

/** Checks each page and saves the list */
export async function saveProductLinks(links: ProductLink[]): Promise<ProductLink[]> {
  const checked = await Promise.all(
    links.map(async ({ name, url, gone, picture }) => {
      const found = await checkPage(url)
      return { name, url, ...(picture ? { picture } : {}), ...(found === 'gone' || (found === 'down' && gone) ? { gone: true } : {}) }
    }),
  )
  const value = JSON.stringify(checked)
  await db
    .insert(settings)
    .values({ key: PRODUCT_LINKS, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
  return checked
}

/** Looks for pages that have moved or gone since they were approved */
export async function recheckProductLinks(): Promise<ProductLink[]> {
  const links = await getProductLinks()
  return links.length > 0 ? saveProductLinks(links) : links
}

/** Previews are drawn again with every change, so an answer is kept for a while */
const recent = new Map<string, { at: number; ok: boolean }>()
const KEEP_MS = 10 * 60_000

async function works(url: string): Promise<boolean> {
  const known = recent.get(url)
  if (known && Date.now() - known.at < KEEP_MS) return known.ok
  const ok = (await checkPage(url)) === 'ok'
  recent.set(url, { at: Date.now(), ok })
  return ok
}

/** For each story in order, the page that shows how the product helps. Only pages that open right now. */
export async function helpPages({ items }: Pick<Newsletter, 'items'>): Promise<(ProductLink | undefined)[]> {
  if (!items.some((item) => item.help && item.helpFrom)) return []
  const links = await getProductLinks()
  return Promise.all(
    items.map(async ({ help, helpFrom }) => {
      const link = help && helpFrom ? linkFor(helpFrom, links) : undefined
      return link && (await works(link.url)) ? link : undefined
    }),
  )
}
