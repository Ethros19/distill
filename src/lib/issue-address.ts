import { appUrl } from './app-url'
import { readDesign, type EmailDesign } from './email-design'
import { allSavedIssues, getPage, getSavedIssue, readSetting } from './page-store'

/**
 * Where an issue is on the web page. It is known before the issue is published,
 * because the email that leads there is made first.
 */

/** Other pages at the same place. Keep in step with the folders in app/news. */
export const RESERVED = ['confirm', 'email-graphic', 'headshot', 'issues', 'join', 'logo', 'photo', 'product-picture']

/** Without a date, so the address stays the same whenever it goes out */
export function slugFor(headline: string): string {
  const words = headline
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return (words.length <= 60 ? words : words.slice(0, 61).replace(/-[^-]*$/, '')) || 'issue'
}

/** The one it has or had, or a new one from its headline that no other issue uses */
export async function slugOf(id: string, headline: string): Promise<string> {
  const saved = await getSavedIssue(id)
  const own = saved.page?.slug ?? saved.edited?.slug ?? saved.slug
  if (own) return own
  const taken = new Set([...RESERVED, ...[...(await allSavedIssues())].flatMap(([other, { page, edited, slug }]) => (other === id ? [] : [page?.slug, edited?.slug, slug]))])
  const wanted = slugFor(headline)
  let slug = wanted
  for (let n = 2; taken.has(slug); n++) slug = `${wanted}-${n}`
  return slug
}

/** The page that the email of this issue leads to. Null when the email holds the whole issue: that was chosen, or readers can't open the page. */
export async function leadsTo(id: string, headline: string, origin = '', design?: EmailDesign): Promise<string | null> {
  const [{ newsletter }, page, { off }] = await Promise.all([design ?? readSetting('email_design').then(readDesign), getPage(), getSavedIssue(id)])
  if (newsletter.email === 'whole' || !page.on || off) return null
  return `${page.address || `${appUrl() ?? origin}/news`}/${await slugOf(id, headline)}`
}
