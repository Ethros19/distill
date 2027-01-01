import { listArticles } from './articles'
import { listIssues } from './issues'
import { NewsletterError, isSettled, syncPage } from './newsletter'
import { draftRun, getSavedIssue, saveIssue } from './page-store'

/**
 * Deletes the web page of an issue that isn't published, with its corrections.
 * The issue itself stays: its email is under Sent, and a synthesis keeps its
 * news. An article that was never emailed is deleted whole instead. See
 * deleteArticle() in lib/articles.ts.
 */
export async function deletePage(id: string): Promise<void> {
  const [status, articles, current] = [await syncPage(), await listArticles(), await draftRun()]
  // After those two, which can publish one that went out from Resend
  const row = (await listIssues()).find((i) => i.id === id)
  if (!row || row.deleted) return
  if (row.state !== 'off') throw new NewsletterError('This issue is published, or will be when its email goes out. Unpublish it first.')
  if ((id === current && !isSettled(status)) || articles.some((a) => a.id === id && a.state === 'draft')) {
    throw new NewsletterError("This issue's email hasn't gone out yet, so its page can't be deleted.")
  }
  // The author's own words belong to the issue, not to its page
  const { take, takeHeading, by } = await getSavedIssue(id)
  await saveIssue(id, { take, takeHeading, by, off: true, deleted: true })
}
