import { FIRST_NAME, NO_NAME, UNSUBSCRIBE } from './digest'
import { NewsletterError, REPLACED_ISSUE, signer, withPicture, withSeries, withWords, type PictureChange, type Review } from './newsletter'
import { changeNext, readNext, type Next } from './next-store'
import { previewPost } from './post-preview'
import { topicPicture, type StoryPicture } from './story-pictures'
import type { TopicIssue, TopicWords } from './topic-issue'
import { buildNextLetter, getEmailDesign } from './weekly-email'

/** Reading and changing the issue that waits for its week. It has no draft in Resend yet, so nothing here can send it. */

const GONE = "This issue isn't waiting any more. It may have become the draft, under Newsletter. Copy anything you want to keep first."

async function open(was: string): Promise<Next> {
  const next = await readNext()
  if (!next) throw new NewsletterError(GONE)
  if (next.issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  return next
}

/** was: the version of the issue that was changed */
async function saveContent(was: string, issue: TopicIssue): Promise<void> {
  if (!(await changeNext((now) => (now.issue.savedAt === was ? { ...now, issue } : null)))) throw new NewsletterError((await readNext()) ? REPLACED_ISSUE : GONE)
}

export async function saveNextWords(words: TopicWords, was: string): Promise<void> {
  await saveContent(was, withWords((await open(was)).issue, words))
}

export async function changeNextPicture(change: PictureChange, was: string): Promise<void> {
  await saveContent(was, await withPicture((await open(was)).issue, change))
}

export async function changeNextSeries(series: string | null, was: string): Promise<void> {
  await saveContent(was, await withSeries((await open(was)).issue, series))
}

/** The author's own words. Empty takes them out. */
export async function saveNextTake(take: string, by: { id: string; name: string } | null, heading: string): Promise<void> {
  const author = take && by ? await signer(by, (await readNext())?.by) : undefined
  if (!(await changeNext((now) => ({ ...now, take: take || undefined, takeHeading: (take && heading) || undefined, by: author })))) throw new NewsletterError(GONE)
}

export interface NextView {
  issue: TopicIssue & { picture?: StoryPicture }
  take: Pick<NonNullable<Review['draft']>, 'take' | 'takeHeading' | 'takeBy'>
  subject: string
  /** Its blog post, when there will be one */
  post: string | null
  /** The email as it would look now */
  html: string
}

export async function viewNext(origin: string): Promise<NextView | null> {
  const next = await readNext()
  return next && viewIssue(next, origin)
}

/** An issue that isn't a draft yet, and the email it would make */
export async function viewIssue(next: Next, origin: string): Promise<NextView> {
  const [design, letter, post] = await Promise.all([getEmailDesign(), buildNextLetter(next, origin), previewPost(next, origin)])
  const picture = topicPicture(next.issue, design, '')
  return {
    issue: { ...next.issue, ...(picture ? { picture } : {}) },
    take: { take: next.take ?? '', takeHeading: next.takeHeading ?? '', takeBy: next.by ? { id: next.by.id, name: next.by.name } : null },
    subject: letter.subject,
    post,
    html: letter.html.replaceAll(FIRST_NAME, NO_NAME).replaceAll(UNSUBSCRIBE, '#'),
  }
}
