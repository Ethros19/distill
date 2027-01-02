import { and, desc, gte, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { db } from '../db'
import type { LLMProvider } from '../llm/provider'
import { readableText } from '../llm/overview-prompt'
import { FIX_NEWS, PICK_NEWS_SYSTEM_PROMPT, WRITE_NEWS_SYSTEM_PROMPT, buildNewsPrompt, buildPickPrompt, type NewsReading } from '../llm/paper-prompt'
import { ICONS, type Icon } from '../graphic-icons'
import { readPicture as readOwnPicture } from '../product-picture'
import { isPublicUrl } from '../public-url'
import { articleText, readPage, readPicture } from '../read-page'
import { inputs } from '../schema'
import { ARTICLE_SOURCES } from '../source-roles'
import { plainWords } from '../topic-issue'
import { readJson, unsourced } from '../topic-writer'
import { metaContent } from '../who-to-tag'
import { z } from 'zod'
import { drawScene, printPhoto, type Size } from './pictures'

/** The news in the paper: chosen from what the feeds brought in, and written from each article itself */

const DAY = 24 * 60 * 60 * 1000
/** A feed can bring in something that is weeks old */
const OLDEST = 3 * DAY
/** For each day the paper covers */
const MAX_LISTED = 150
const MAX_CHARS = { lead: 30_000, story: 12_000, also: 2_000 }
/** Shorter than this is a summary, whatever the site calls it */
const FULL_CHARS = 1_200
const MAX_ADDRESS = 2_000

export interface Article {
  url: string
  publication: string
  title: string
  summary: string
  content: string
  stream: string | null
  at: Date
}

/** What a picture is made from, so it can be printed again for another place on the page */
/** own: a picture a person added, by its id */
export type PictureSource = { photo: string } | { drawing: Icon[] } | { own: string }

export interface Picture {
  png: Buffer
  alt: string
  credit: string
  size?: Size
  from?: PictureSource
}

export interface Story {
  headline: string
  paragraphs: string[]
  /** Its paragraphs are Markdown, because a person wrote or changed them */
  rich?: boolean
  url: string
  publication: string
  stream: string | null
  picture: Picture | null
}

/** A single sentence, with its article */
export interface Short {
  text: string
  url: string
  publication: string
  stream: string | null
}

export interface News {
  lead: (Story & { standfirst: string; forUs: string }) | null
  second: Story | null
  stories: Story[]
  also: Short[]
}

const oneLine = (text: string) => plainWords(text).replace(/\s+/g, ' ').trim()

/** A feed's name can end in how it arrives, as in "The Paper → Email" */
const publicationName = (feed: string | null) => {
  const name = (feed ?? '').split('→')[0].trim()
  // Added by hand
  return name === 'dashboard' ? '' : name
}

/** Articles that came in since this moment, newest first, without the ones already told */
export async function loadNews(since: Date, told: string[] = [], days = 1): Promise<Article[]> {
  const rows = await db
    .select({ url: inputs.feedUrl, contributor: inputs.contributor, summary: inputs.summary, content: inputs.rawContent, stream: inputs.stream, createdAt: inputs.createdAt, publishedAt: inputs.publishedAt })
    .from(inputs)
    .where(and(gte(inputs.createdAt, since), or(isNull(inputs.publishedAt), gte(inputs.publishedAt, new Date(since.getTime() - OLDEST))), inArray(inputs.source, ARTICLE_SOURCES), isNotNull(inputs.feedUrl)))
    .orderBy(desc(inputs.createdAt))
    .limit(MAX_LISTED * Math.min(days, 3))
  const seen = new Set(told)
  return rows.flatMap(({ url, contributor, summary, content, stream, createdAt, publishedAt }) => {
    if (!url || !isPublicUrl(url) || seen.has(url)) return []
    seen.add(url)
    const site = new URL(url).hostname.replace(/^www\./, '')
    const title = oneLine(content.split('\n').find((line) => line.trim()) ?? '').slice(0, 200)
    return [{ url, publication: publicationName(contributor) || site, title: title || site, summary: summary ?? '', content, stream, at: publishedAt ?? createdAt }]
  })
}

const number = z.number().int()
const PickSchema = z.object({ lead: number.nullish(), second: number.nullish(), stories: z.array(number).default([]), also: z.array(number).default([]) })

export interface Picked<T = Article> {
  lead: T | null
  second: T | null
  stories: T[]
  also: T[]
}

/** Each article has one job. A number that isn't on the list is dropped. */
export function parsePick<T>(answer: string, articles: T[]): Picked<T> {
  const pick = PickSchema.parse(readJson(answer))
  const used = new Set<number>()
  const take = (list: (number | null | undefined)[], most: number) =>
    list.flatMap((n) => (n && articles[n - 1] && !used.has(n) ? (used.add(n), [articles[n - 1]]) : [])).slice(0, most)
  const [lead = null] = take([pick.lead], 1)
  const [second = null] = take([pick.second], 1)
  return { lead, second, stories: take(pick.stories, 4), also: take(pick.also, 4) }
}

const text = (max: number) => z.string().transform(oneLine).pipe(z.string().min(1).max(max))
const icons = z.array(z.string()).default([]).transform((names) => names.filter((n): n is Icon => Object.hasOwn(ICONS, n)).slice(0, 3))
const WrittenSchema = z.object({
  lead: z.object({ article: number, headline: text(120), standfirst: text(220), paragraphs: z.array(text(900)).min(1).max(5), forUs: z.string().transform(oneLine).pipe(z.string().max(600)).default(''), drawing: icons }).nullish(),
  stories: z.array(z.object({ article: number, headline: text(110), paragraphs: z.array(text(700)).min(1).max(3), drawing: icons })).default([]),
  also: z.array(z.object({ article: number, text: text(260) })).default([]),
})
type Written = z.infer<typeof WrittenSchema>

/** Figures and quotes that the article doesn't have, by the article they are in */
export function checkWritten(written: Written, sources: { title: string; text: string }[], about: string): Map<number, string[]> {
  const wrong = new Map<number, string[]>()
  const check = (n: number, words: string[], extra = '') => {
    const source = sources[n - 1]
    const found = source ? unsourced(words.join('\n'), [source.title, source.text, extra]) : ['an article that is not on the list']
    if (found.length > 0) wrong.set(n, [...(wrong.get(n) ?? []), ...found])
  }
  const { lead, stories, also } = written
  if (lead) {
    check(lead.article, [lead.headline, lead.standfirst, ...lead.paragraphs])
    check(lead.article, [lead.forUs], about)
  }
  for (const s of stories) check(s.article, [s.headline, ...s.paragraphs])
  for (const a of also) check(a.article, [a.text])
  return wrong
}

interface Read {
  article: Article
  job: NewsReading['job']
  full: boolean
  text: string
  /** The address of its picture */
  picture: string | null
}

/** The address of the picture a page asks others to show for it */
export function pictureOf({ url, html }: { url: URL; html: string }): string | null {
  const image = metaContent(html, 'og:image', MAX_ADDRESS)[0] ?? metaContent(html, 'twitter:image', MAX_ADDRESS)[0]
  try {
    return image ? new URL(image, url).toString() : null
  } catch {
    return null
  }
}

async function read(article: Article, job: NewsReading['job']): Promise<Read> {
  const max = MAX_CHARS[job]
  const stored = readableText(article.content)
  const page = job === 'also' ? null : await readPage(article.url)
  const found = page ? readableText(articleText(page.html)) : ''
  const longest = found.length > stored.length ? found : stored
  const full = longest.length >= FULL_CHARS
  const picture = page && pictureOf(page)
  // A site shows its own logo when an article has no picture
  const home = picture ? await readPage(page.url.origin) : null
  return { article, job, full, text: full ? longest.slice(0, max) : [stored || article.title, article.summary].filter(Boolean).join('\n').slice(0, max), picture: home && pictureOf(home) === picture ? null : picture }
}

/** Null when it can't be printed, such as a photo that is gone */
export async function printPicture(from: PictureSource, size: Size, publication: string): Promise<Picture | null> {
  if ('photo' in from) {
    const photo = await readPicture(from.photo)
    const png = photo && (await printPhoto(photo, size))
    return png && { png, alt: `Picture from ${publication}`, credit: `Picture: ${publication}`, size, from }
  }
  if ('own' in from) {
    const own = await readOwnPicture(from.own)
    const png = own && (await printPhoto(own.bytes, size))
    return png && { png, alt: '', credit: '', size, from }
  }
  const { drawing } = from
  if (drawing.length === 0) return null
  return { png: await drawScene(drawing, size), alt: `Drawing of ${drawing.map((d) => d.replace(/-/g, ' ')).join(', ')}`, credit: 'Drawing: Distill', size, from }
}

/** Its own photo, or a drawing. A photo that several articles share is only their site's logo. */
async function illustrate({ article, picture }: Read, drawing: Icon[], size: Size, shared: Set<string>): Promise<Picture | null> {
  const photo = picture && !shared.has(picture) ? await printPicture({ photo: picture }, size, article.publication) : null
  return photo ?? printPicture({ drawing }, size, article.publication)
}

export interface Desk {
  provider: LLMProvider
  /** The company, for choosing and for what the lead means to it */
  about: string
  wording: string
  /** A stream's name, for the model and for the paper's sections */
  subjectOf: (stream: string | null) => string
}

/** Chooses and writes the news. Throws when the AI can't be reached. */
export async function writeNews(articles: Article[], { provider, about, wording, subjectOf }: Desk): Promise<News> {
  const none: News = { lead: null, second: null, stories: [], also: [] }
  if (articles.length === 0) return none
  const picked = parsePick(
    await provider.generateText({
      system: PICK_NEWS_SYSTEM_PROMPT,
      prompt: buildPickPrompt(articles.map((a) => ({ title: a.title, publication: a.publication, subject: subjectOf(a.stream), date: a.at.toISOString().slice(0, 10), summary: (a.summary || readableText(a.content)).slice(0, 400) })), about),
      quality: 'best',
    }),
    articles,
  )
  const reads = await Promise.all([
    ...(picked.lead ? [read(picked.lead, 'lead')] : []),
    ...[...(picked.second ? [picked.second] : []), ...picked.stories].map((a) => read(a, 'story')),
    ...picked.also.map((a) => read(a, 'also')),
  ])
  if (reads.length === 0) return none

  const prompt = buildNewsPrompt(reads.map(({ article, ...r }) => ({ ...r, title: article.title, publication: article.publication, date: article.at.toISOString().slice(0, 10) })), about)
  const sources = reads.map(({ article, text: words }) => ({ title: article.title, text: `${words}\n${article.summary}` }))
  const write = async (again = '') => {
    const written = WrittenSchema.parse(readJson(await provider.generateText({ system: WRITE_NEWS_SYSTEM_PROMPT + wording, prompt: prompt + again, quality: 'best' })))
    return { written, wrong: checkWritten(written, sources, about) }
  }
  let result = await write().catch((error) => {
    console.error('[paper] first try at the news failed:', error instanceof Error ? error.message : error)
    return null
  })
  if (!result || result.wrong.size > 0) {
    const problems = result ? [...result.wrong].map(([n, found]) => `Article ${n}: not in the article: ${found.join(', ')}`) : ['It was not the JSON that was asked for.']
    const next = await write(FIX_NEWS(problems)).catch((error) => {
      if (!result) throw error
      return null
    })
    if (next && (!result || next.wrong.size <= result.wrong.size)) result = next
  }
  const { written, wrong } = result!

  const addresses = reads.flatMap((r) => r.picture ?? [])
  const shared = new Set(addresses.filter((a, i) => addresses.indexOf(a) !== i))
  /** A story that still has a figure its article doesn't is told in the words that were stored with the article */
  const story = async (r: Read, words: { headline: string; paragraphs: string[]; drawing: Icon[] } | undefined, size: Size): Promise<Story> => {
    const { url, publication, stream, title, summary } = r.article
    const sure = words && !wrong.has(reads.indexOf(r) + 1)
    return { headline: sure ? words.headline : title, paragraphs: sure ? words.paragraphs : summary ? [oneLine(summary)] : [], url, publication, stream, picture: await illustrate(r, words?.drawing ?? [], size, shared) }
  }
  const wordsFor = (r: Read) => written.stories.find((s) => s.article === reads.indexOf(r) + 1)

  const leadRead = reads.find((r) => r.job === 'lead')
  const { lead } = written
  const leadSure = lead && leadRead && lead.article === reads.indexOf(leadRead) + 1 && !wrong.has(lead.article)
  const [front, others] = await Promise.all([
    leadRead ? story(leadRead, lead ?? undefined, 'lead') : null,
    Promise.all(reads.filter((r) => r.job === 'story').map((r) => story(r, wordsFor(r), 'story'))),
  ])
  return {
    lead: front && { ...front, standfirst: leadSure ? lead.standfirst : '', forUs: leadSure ? lead.forUs : '' },
    second: picked.second ? others[0] : null,
    stories: picked.second ? others.slice(1) : others,
    also: written.also.flatMap(({ article: n, text: words }) => {
      const r = reads[n - 1]
      return r?.job === 'also' && !wrong.has(n) ? [{ text: words, url: r.article.url, publication: r.article.publication, stream: r.article.stream }] : []
    }),
  }
}
