import { comingIssue, newsView } from './issues'
import { renderIssue, type NewsView } from './news-html'
import type { PublishedIssue } from './newsletter-page'
import type { Next } from './next-store'
import { getPage, getPhoto } from './page-store'

/** One issue as its web page, with every picture from here, because the page's own address may not work yet */
export function previewIssue(view: NewsView, origin: string, issue: PublishedIssue, photo: { type: string; bytes: Buffer } | null): string {
  const here = { ...view, base: `${origin}/news` }
  return withPhoto(renderIssue(here, issue), here, photo)
}

/** The photo's own address only works once the page is on */
export const withPhoto = (html: string, { base, photo: path }: { base: string; photo: string | null }, photo: { type: string; bytes: Buffer } | null) =>
  photo ? html.replaceAll(`${base}/${path}`, () => `data:${photo.type};base64,${photo.bytes.toString('base64')}`) : html

/** The blog post that goes up with an email. Null when readers won't get one. settled: the email went out or is scheduled. */
export async function previewPost(which: string | Next | null | undefined, origin: string, settled = false): Promise<string | null> {
  if (!which || !(await getPage()).on) return null
  const [view, issue, photo] = await Promise.all([newsView(origin), comingIssue(which, settled), getPhoto()])
  return issue && previewIssue(view, origin, issue, photo)
}
