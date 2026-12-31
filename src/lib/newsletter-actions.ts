import { z } from 'zod'
import { LoadedIssueSchema } from './issue-file'
import { TAKE_MAX } from './newsletter-page'
import { PICTURE_ID } from './product-picture'
import { SeriesId } from './series'
import { TopicWordsSchema } from './topic-issue'

/** What can be done to an issue, whether it is the week's or an extra one */

export const PersonName = z.string().trim().max(100).default('')
/** The version of the issue that was changed */
const Was = z.string().min(1).max(40)

export const DraftAction = z.object({ action: z.literal('draft') })
export const WordsAction = z.object({ action: z.literal('words'), words: TopicWordsSchema, was: Was })
export const TopicPictureAction = z.object({ action: z.literal('topic-picture'), change: z.union([z.enum(['draw', 'remove']), z.object({ photo: z.string().regex(PICTURE_ID), alt: z.string().trim().max(300).default('') })]), was: Was })
/** Which series the issue belongs to. Null for none. */
export const SeriesAction = z.object({ action: z.literal('series'), series: SeriesId.nullable(), was: Was })
export const LoadAction = z.object({ action: z.literal('load'), issue: LoadedIssueSchema })
export const TakeAction = z.object({ action: z.literal('take'), heading: z.string().trim().max(120).default(''), take: z.string().trim().max(TAKE_MAX), by: z.object({ id: z.string().min(1).max(100), name: PersonName }).nullable().default(null) })
export const TestAction = z.object({ action: z.literal('test'), to: z.array(z.string().trim().pipe(z.email('Check the email addresses.'))).min(1, 'Enter an email address.').max(5, 'Send a test to 5 people at most.') })
export const SendAction = z.object({ action: z.literal('send'), version: z.string().length(64), at: z.iso.datetime().optional() })

/** What to tell the person when what they sent isn't right. Only for what they typed: the rest means the page is old. */
export function problemWith(error: z.ZodError): string {
  const [issue] = error.issues
  return ['to', 'words', 'issue', 'label', 'topic'].includes(String(issue.path[0])) ? issue.message : 'Reload the page and try again.'
}
