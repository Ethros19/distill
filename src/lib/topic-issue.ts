import { z } from 'zod'
import type { Quarter } from './quarter'
import type { Graphic } from './story-graphic'

/** An issue that tells one story in depth. Safe to import from client components. */

export const FORMATS = ['topic', 'survey'] as const
export type Format = (typeof FORMATS)[number]

/** A story from the week's news that could carry an issue by itself */
export interface TopicIdea {
  /** As a reader would say it, often a question */
  topic: string
  /** Why it is worth a whole issue */
  why: string
  /** Input ids, the main article first */
  market: string[]
  /** The id of the series it fits, when there are any */
  series?: string
}

/**
 * The words of an issue, in the order of the email. Your take comes after the
 * story and is kept apart, with who signed it. Formatted text is Markdown, and
 * each second-level heading starts a new block. An empty part is left out.
 */
export interface TopicWords {
  headline: string
  /** What an inbox shows after the subject */
  preview: string
  intro: string
  story: string
  /** A second story, from the readers' own industry */
  nearby: string
  /** Something that has nothing to do with the news. Only ever written by a person. */
  moment: string
  links: string
  signoff: string
}
export const MARKDOWN_PARTS = ['story', 'nearby', 'moment', 'links', 'signoff'] as const satisfies (keyof TopicWords)[]

/** An article behind the issue */
export interface TopicSource {
  id: string
  url: string
  /** Its publication */
  label: string
  title: string
  /** False when only a short summary could be read */
  full: boolean
  /** Only one of the links at the end, for which a summary is enough */
  link?: boolean
}

export interface TopicIssue extends TopicWords {
  /** What was asked for */
  topic: string
  /** The id of the series it belongs to. See lib/series.ts. */
  series?: string
  /** The quarter whose trend report it was written from */
  report?: Quarter
  /** Drawn from the story. Shows under the opening, like photo, which comes first. */
  graphic?: Graphic
  /** The id of a picture someone added */
  photo?: string
  photoAlt?: string
  /** For the person to answer in their own words. Readers never see them. */
  questions: string[]
  /** Input ids */
  market: string[]
  sources: TopicSource[]
  /** Figures and quotes that aren't in the articles Distill read */
  check: string[]
  /** 'person' when it was written outside Distill */
  by: 'distill' | 'person'
  writtenAt: string
  /** Changes with every save, so a draft that is behind can be told apart */
  savedAt: string
}

const PART_MAX = 12_000
const markdown = z.string().trim().max(PART_MAX, 'That part is too long. Shorten it and try again.').default('')

/** What a person can change */
export const TopicWordsSchema = z.object({
  headline: z.string().trim().min(1, 'Enter a subject line.').max(200),
  preview: z.string().trim().max(200).default(''),
  intro: z.string().trim().max(5000, 'The introduction is too long. Shorten it and try again.').default(''),
  story: markdown.pipe(z.string().min(1, 'The story is empty.')),
  nearby: markdown,
  moment: markdown,
  links: markdown,
  signoff: markdown,
})

/** What is asked for. Long enough for a sentence or two. */
export const TOPIC_MAX = 300

export interface Block {
  /** Empty for what comes before the first heading */
  title: string
  text: string
}

const FENCE = /^\s*(```|~~~)/

/** Each second-level heading starts a new block */
export function blocksOf(markdownText: string): Block[] {
  const blocks: { title: string; lines: string[] }[] = [{ title: '', lines: [] }]
  let fenced = false
  for (const row of markdownText.split('\n')) {
    if (FENCE.test(row)) fenced = !fenced
    const title = fenced ? undefined : row.match(/^##(?!#)\s+(.*?)\s*#*\s*$/)?.[1]
    if (title) blocks.push({ title: plainWords(title), lines: [] })
    else blocks.at(-1)!.lines.push(row)
  }
  return blocks.map(({ title, lines }) => ({ title, text: lines.join('\n').trim() })).filter(({ title, text }) => title || text)
}

/** Where a part is on the web page, for links to it. n: its place among the headed parts, from 0. */
/**
 * Where each part is in an issue, from its heading. Not from its place: a part
 * may be moved or taken out after the email was made, and a link must never
 * open another one.
 */
export function partIds(parts: { title: string }[]): string[] {
  const seen = new Map<string, number>()
  return parts.map(({ title }) => {
    const words = title.normalize('NFKC').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
    const id = ['story', [...words].slice(0, 60).join('')].filter(Boolean).join('-')
    const n = (seen.get(id) ?? 0) + 1
    seen.set(id, n)
    return n === 1 ? id : `${id}--${n}`
  })
}
export const TAKE_ID = 'take'
export const ALSO_ID = 'also'

/** What an issue can be linked at: each heading in its story, then those of the one closer to home */
export const headedParts = ({ story, nearby }: Pick<TopicWords, 'story' | 'nearby'>): Block[] => [...blocksOf(story), ...blocksOf(nearby)].filter(({ title }) => title)

/** A bracket or a space in an address would end the link early */
export const bracketed = (url: string) => url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')

export interface Point {
  title: string
  /** Markdown */
  text: string
  /** Input ids of the articles it links to, or of all those behind the issue when it links to none */
  market: string[]
}

/** What an issue is made of: each heading in its story, and the one closer to home. Without headings, the whole story is one. */
export function pointsOf({ headline, story, nearby, sources, market }: Pick<TopicIssue, 'headline' | 'story' | 'nearby' | 'sources' | 'market'>): Point[] {
  const behind = (text: string) => {
    const linked = sources.filter(({ url }) => text.includes(`(${bracketed(url)})`)).map(({ id }) => id)
    return linked.length > 0 ? linked : market
  }
  const inStory = blocksOf(story)
  const blocks = [...(inStory.some(({ title }) => title) ? inStory : [{ title: headline, text: story }]), ...blocksOf(nearby)]
  const titled = blocks.filter(({ title }) => title)
  // Words before the first heading open the first point
  const opening = blocks[0].title ? '' : `${blocks[0].text}\n\n`
  return titled.map(({ title, text }, i) => ({ title, text: i === 0 ? opening + text : text, market: behind(i === 0 ? opening + text : text) }))
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

/** Markdown as the words a reader sees, for a heading, a LinkedIn prompt or a check */
export function plainWords(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[\s(\u201c"])[*_](?=\S)([^*_\n]*?\S)[*_](?=$|[\s).,;:!?\u201d"])/gm, '$1$2')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity])
    .replace(/\\([\\`*_{}[\]()#+.!-])/g, '$1')
    .trim()
}

/** The one the email, the web page and LinkedIn lead with */
export const isTopicWeek = <T extends { format?: Format; issue?: TopicIssue }>(newsletter: T | null | undefined): newsletter is T & { issue: TopicIssue } =>
  newsletter?.format === 'topic' && newsletter.issue !== undefined

/** Someone still has to choose what this issue is about */
export const needsTopic = (newsletter: { format?: Format; issue?: TopicIssue } | null | undefined): boolean => newsletter?.format === 'topic' && !newsletter.issue
