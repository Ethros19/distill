import { z } from 'zod'
import { TAKE_MAX } from './newsletter-page'
import { TOPIC_MAX, TopicWordsSchema } from './topic-issue'

/** An issue written outside Distill. Safe to import from client components. */

const PICTURE = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/
/** Where a loaded issue refers to a picture it carries */
export const LOADED_PICTURE = /\(picture:([\w-]{1,60})\)/g

/** An issue written outside Distill, with its pictures inside. See docs/newsletter-formats.md. */
export const IssueFileSchema = TopicWordsSchema.extend({
  distill: z.literal('issue', "This isn't a Distill issue file."),
  topic: z.string().trim().max(TOPIC_MAX).default(''),
  takeHeading: z.string().trim().max(120).default(''),
  take: z.string().trim().max(TAKE_MAX).default(''),
  /** The picture under the opening, by name */
  picture: z.object({ name: z.string().max(60), alt: z.string().trim().max(300).default('') }).nullish(),
  pictures: z.record(z.string().regex(/^[\w-]{1,60}$/), z.string().max(3_000_000).regex(PICTURE, 'Pictures have to be PNG or JPEG.')).default({}),
})
export type IssueFile = z.infer<typeof IssueFileSchema>

/** What the browser sends once the pictures are saved */
export const LoadedIssueSchema = TopicWordsSchema.extend({
  topic: IssueFileSchema.shape.topic,
  takeHeading: IssueFileSchema.shape.takeHeading,
  take: IssueFileSchema.shape.take,
  photo: z.string().regex(/^[0-9a-f]{32}$/).nullish(),
  photoAlt: z.string().trim().max(300).default(''),
})
export type LoadedIssue = z.infer<typeof LoadedIssueSchema>
