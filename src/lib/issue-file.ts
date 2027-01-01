import { z } from 'zod'
import { TAKE_MAX } from './newsletter-page'
import { SeriesId } from './series'
import { MARKDOWN_PARTS, TOPIC_MAX, TopicWordsSchema, type TopicWords } from './topic-issue'

/** An issue written outside Distill. Safe to import from client components. */

const PICTURE = /^data:image\/(?:png|jpeg|gif);base64,[A-Za-z0-9+/]+=*$/
/** Where a loaded issue refers to a picture it carries */
export const LOADED_PICTURE = /\(picture:([\w-]{1,60})\)/g

/** An issue written outside Distill, with its pictures inside. See docs/newsletter-formats.md. */
export const IssueFileSchema = TopicWordsSchema.extend({
  distill: z.literal('issue', "This isn't a Distill issue file."),
  topic: z.string().trim().max(TOPIC_MAX).default(''),
  /** The id of its series, which another Distill doesn't have */
  series: SeriesId.optional(),
  takeHeading: z.string().trim().max(120).default(''),
  take: z.string().trim().max(TAKE_MAX).default(''),
  /** The picture under the opening, by name */
  picture: z.object({ name: z.string().max(60), alt: z.string().trim().max(300).default('') }).nullish(),
  pictures: z.record(z.string().regex(/^[\w-]{1,60}$/), z.string().max(3_000_000).regex(PICTURE, 'Pictures have to be PNG, JPEG or GIF.')).default({}),
})
export type IssueFile = z.infer<typeof IssueFileSchema>

/** A picture that was added in Distill */
const OWN_PICTURE = /\(\/product-picture\/([0-9a-f]{32})\)/g

/** The same file from an issue in Distill, so it can be loaded again another week. fetchPicture: gives a picture as a data: address. */
export async function toIssueFile(issue: { words: TopicWords; topic: string; series?: string; take: string; takeHeading: string; picture?: { src: string; alt: string } }, fetchPicture: (src: string) => Promise<string>): Promise<IssueFile> {
  const { words, topic, series, take, takeHeading, picture } = issue
  const names = new Map<string, string>()
  const carry = (text: string) =>
    text.replace(OWN_PICTURE, (_, id: string) => {
      const src = `/product-picture/${id}`
      if (!names.has(src)) names.set(src, `picture-${names.size + 1}`)
      return `(picture:${names.get(src)})`
    })
  const parts = Object.fromEntries(MARKDOWN_PARTS.map((part) => [part, carry(words[part])]))
  const own = carry(take)
  if (picture) names.set(picture.src, names.get(picture.src) ?? 'cover')
  const pictures: Record<string, string> = {}
  for (const [src, name] of names) pictures[name] = await fetchPicture(src)
  const file = IssueFileSchema.safeParse({ distill: 'issue', ...words, ...parts, topic, ...(series ? { series } : {}), take: own, takeHeading: own ? takeHeading : '', ...(picture ? { picture: { name: names.get(picture.src)!, alt: picture.alt.slice(0, 300) } } : {}), pictures })
  if (!file.success) throw new Error(file.error.issues[0].message)
  return file.data
}

/** What the browser sends once the pictures are saved */
export const LoadedIssueSchema = TopicWordsSchema.extend({
  topic: IssueFileSchema.shape.topic,
  series: IssueFileSchema.shape.series,
  takeHeading: IssueFileSchema.shape.takeHeading,
  take: IssueFileSchema.shape.take,
  photo: z.string().regex(/^[0-9a-f]{32}$/).nullish(),
  photoAlt: z.string().trim().max(300).default(''),
})
export type LoadedIssue = z.infer<typeof LoadedIssueSchema>
