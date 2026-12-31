import { z } from 'zod'
import { link, text } from './email-design'
import type { SeriesMark } from './series'
import { TopicWordsSchema, type TopicWords } from './topic-issue'

/** The newsletter's public page: what a company can change about it. Safe to import from client components. */

export const PageSettingsSchema = z.object({
  /** Nothing is public until this is on */
  on: z.boolean().default(false),
  /** Where readers find it when it is shown on the company's own site. Empty means here, at /news. */
  address: link.transform((v) => v.replace(/[/?#]+$/, '')),
  homepage: link,
  /** The company as readers know it. Empty means its name in Settings. */
  company: text(80),
  /** What the newsletter is about. Stories that fit are chosen first. */
  covers: text(200),
  intro: text(300),
  author: text(80),
  role: text(80),
  bio: text(600),
  /** How it is made */
  how: text(1000),
  button: text(30),
  note: text(120),
  privacyUrl: link,
})
export type PageSettings = z.infer<typeof PageSettingsSchema>

/** Stands in for each reader's first name in a take. People can also type it. */
export const FIRST_NAME_WORDS = '{first name}'
/** Spaces, capitals and extra braces don't matter */
export const FIRST_NAME_TYPED = /\{+\s*first ?name\s*\}+/gi

/** Where a picture that was uploaded to Distill is, from the first slash. Nothing else can be shown in a take. */
export const PICTURE_PATH = /^\/product-picture\/[0-9a-f]{32}$/

/** With its formatting and links */
export const TAKE_MAX = 3000

/** What shows where a company left a box empty */
export const pageDefaults = ({ author }: Pick<PageSettings, 'author'>, every: 1 | 2) => ({
  intro: 'What is happening in our industry, and what it means for you.',
  how: `We use a tool called Distill to keep up with our industry. It reads what industry publications put out, and uses AI to draft a short summary with its sources. ${author || 'One of us'} checks it and decides what goes out.\n\nStories link to the original wherever it is public, so you can check them for yourself.`,
  button: 'Send it to me',
  note: `One email ${every === 2 ? 'every two weeks' : 'a week'}. Leave whenever you like.`,
})

export const takeTitle = (author: string) => (author ? `${author.split(/\s+/)[0]}'s take` : 'Our take')

/** The line under that title, when it says more than the title does */
export const fullName = (author: string) => (/\s/.test(author.trim()) ? author : '')

/** Whether an email has this person's newest name and photo beside their take */
export function showsAuthor(html: string, { name, photo }: { name: string; photo: string | null }): boolean {
  const plain = html.replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return (html.match(/\/headshot\/([0-9a-f]{32})/)?.[1] ?? null) === photo && (!name || plain.includes(fullName(name) || takeTitle(name)) || plain.includes(`>${name}<`))
}

export function readPage(saved: string | undefined): PageSettings {
  try {
    const parsed = PageSettingsSchema.safeParse(JSON.parse(saved ?? '{}'))
    if (parsed.success) return parsed.data
    console.error('[news] saved page settings are not valid, using defaults')
  } catch {
    console.error('[news] saved page settings are not JSON, using defaults')
  }
  return PageSettingsSchema.parse({})
}

/** The words that say what a line is about, cut short so "costs" and "costing" match */
export const topicsOf = (text: string) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 5)))
const COMMON = new Set(['about', 'after', 'also', 'before', 'best', 'every', 'from', 'have', 'into', 'just', 'more', 'most', 'news', 'over', 'says', 'than', 'that', 'their', 'they', 'this', 'week', 'what', 'when', 'will', 'with', 'your'])

export const sharedTopics = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length

/** One line of the "For the latest issue, we read…" list */
export interface Headline {
  title: string
  /** 'in': its story made the issue. 'help': and the company's product answers it. */
  mark?: 'in' | 'help'
}

export interface Source {
  url: string
  label: string
}

/** A drawing of the story, a picture of the product, or one that someone added */
export interface Picture {
  kind: 'drawn' | 'product' | 'photo'
  /** Its address under the page's own, from the first slash */
  path: string
  alt: string
}

/** The words of an issue about one story, apart from those every issue has */
export type PublishedTopic = Omit<TopicWords, 'headline' | 'intro' | 'preview'> & {
  picture?: Picture
  /** The heading over the take, when it has one of its own */
  takeHeading?: string
}

/** An issue as it went out. A copy, so nothing that changes later changes what was published. */
export interface PublishedIssue {
  slug: string
  /** When it goes public. In the future for one that is scheduled. */
  at: string
  /** Put there by a scheduled send, so it goes again if that is cancelled */
  scheduled?: boolean
  /** What an extra issue is called. A week's issue has none. */
  label?: string
  /** What kind of issue it is. Its icon is an address under the page's own, from the first slash. */
  series?: SeriesMark
  headline: string
  intro: string
  take?: string
  /** Who the take is from, when it isn't the author named on the page */
  takeBy?: { name: string; photo?: string }
  items: { title: string; what: string; why?: string; help?: string; helpPage?: string; picture?: Picture; sources: Source[] }[]
  also: { text: string; sources: Source[] }[]
  /** An issue about one story. It then has no items or also. */
  topic?: PublishedTopic
  read: { count: number; headlines: Headline[] }
  /** Tells readers what was put right */
  correction?: string
  /** When someone last changed it by hand */
  editedAt?: string
}

const words = text(5000)
const needed = (what: string) => z.string().trim().min(1, `Enter ${what}.`).max(5000)
const links = z.array(link.refine((v) => v !== '', 'Enter a full web address')).max(20).transform((urls) => [...new Set(urls)])

const { story, nearby, moment, links: linkList, signoff } = TopicWordsSchema.shape

/** What can be changed in an issue that is on the page. Its address and date stay, so links to it keep working. */
export const IssueEditSchema = z.object({
  headline: needed('a headline'),
  intro: words,
  correction: words,
  take: words,
  items: z
    .array(
      z.object({
        /** Its place among the stories as they are now, which is where its picture comes from */
        from: z.number().int().min(0),
        title: needed('a title'),
        what: needed('what happened'),
        why: words,
        help: words,
        helpPage: link,
        sources: links,
        picture: z.boolean(),
      }),
    )
    .max(50),
  /** For an issue about one story, in place of items */
  topic: z.object({ story, nearby, moment, links: linkList, signoff, takeHeading: text(120), picture: z.boolean() }).optional(),
  also: z.array(z.object({ text: needed('some text'), sources: links })).max(50),
  headlines: z.array(z.object({ title: needed('a title'), mark: z.enum(['in', 'help']).optional() })).max(50),
}).refine(({ items, topic }) => topic !== undefined || items.length > 0, { path: ['items'], message: 'Keep at least one story. To remove the whole issue, take it off the page.' })
export type IssueEdit = z.infer<typeof IssueEditSchema>

const editedTopic = ({ picture: before }: PublishedTopic, { picture, takeHeading, ...words }: NonNullable<IssueEdit['topic']>): PublishedTopic => ({
  ...words,
  ...(takeHeading ? { takeHeading } : {}),
  ...(picture && before ? { picture: before } : {}),
})

/** The issue with these changes. Pictures can only be kept or taken out. */
export function applyEdit(issue: PublishedIssue, edit: IssueEdit): PublishedIssue {
  const named = (urls: string[], before: Source[] = []) => urls.map((url) => before.find((s) => s.url === url) ?? { url, label: new URL(url).hostname.replace(/^www\./, '') })
  const { slug, at, scheduled, label, series, takeBy, read, editedAt } = issue
  return {
    slug,
    at,
    ...(scheduled ? { scheduled } : {}),
    ...(editedAt ? { editedAt } : {}),
    ...(label ? { label } : {}),
    ...(series ? { series } : {}),
    headline: edit.headline,
    intro: edit.intro,
    ...(edit.correction ? { correction: edit.correction } : {}),
    ...(edit.take ? { take: edit.take, ...(takeBy ? { takeBy } : {}) } : {}),
    items: edit.items.map(({ from, title, what, why, help, helpPage, sources, picture }) => {
      const before = issue.items[from]
      return {
        title,
        what,
        ...(why ? { why } : {}),
        ...(help ? { help, ...(helpPage ? { helpPage } : {}) } : {}),
        ...(picture && before?.picture ? { picture: before.picture } : {}),
        sources: named(sources, before?.sources),
      }
    }),
    also: edit.also.map(({ text, sources }) => ({ text, sources: named(sources, issue.also.flatMap((a) => a.sources)) })),
    ...(issue.topic ? { topic: edit.topic ? editedTopic(issue.topic, edit.topic) : issue.topic } : {}),
    read: { ...read, headlines: edit.headlines },
  }
}
