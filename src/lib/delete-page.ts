import { listExtras } from './extra-issues'
import { listIssues } from './issues'
import { NewsletterError, isSettled, syncPage } from './newsletter'
import { draftRun, getSavedIssue, saveIssue } from './page-store'

/**
 * Deletes the web page of an issue that isn't published, with its corrections.
 * The issue itself stays: its email is under Sent, and a synthesis keeps its
 * news. One whose email hasn't gone out can't be, because sending publishes it.
 */
export async function deletePage(id: string): Promise<void> {
  const [status, extras, current] = [await syncPage(), await listExtras(), await draftRun()]
  // After those two, which can publish one that went out from Resend
  const row = (await listIssues()).find((i) => i.id === id)
  if (!row || row.deleted) return
  if (row.state !== 'off') throw new NewsletterError('This issue is published, or will be when its email goes out. Unpublish it first.')
  if ((id === current && !isSettled(status)) || extras.some((e) => e.id === id && e.state === 'draft')) {
    throw new NewsletterError("This issue's email hasn't gone out yet, so its page can't be deleted.")
  }
  // The author's own words belong to the issue, not to its page
  const { take, takeHeading, by } = await getSavedIssue(id)
  await saveIssue(id, { take, takeHeading, by, off: true, deleted: true })
}
