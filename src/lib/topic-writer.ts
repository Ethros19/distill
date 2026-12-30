import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { chooseGraphics } from './choose-graphics'
import { db } from './db'
import type { LLMProvider } from './llm/provider'
import {
  FIND_ARTICLES_SYSTEM_PROMPT,
  SUGGEST_TOPICS_SYSTEM_PROMPT,
  WRITE_TOPIC_SYSTEM_PROMPT,
  buildFindPrompt,
  buildSuggestPrompt,
  buildWritePrompt,
  subjectRules,
  type ListedArticle,
  type Reading,
} from './llm/topic-prompt'
import { newsletterFocusRules, readableText } from './llm/overview-prompt'
import { isPublicUrl } from './public-url'
import { articleText, readPage } from './read-page'
import { inputs, syntheses } from './schema'
import { ARTICLE_SOURCES } from './source-roles'
import { strategyRules } from './strategy'
import { plainWords, type TopicIdea, type TopicIssue, type TopicSource, type TopicWords } from './topic-issue'

/**
 * Writes an issue about one story, from the full articles behind it. Only
 * articles with a public address are used, so a reader can check every part of
 * it, and nothing from an email, a call or a customer can get in.
 */

/** A reason that can be shown to the person using Distill */
export class TopicError extends Error {}

/** A story can build for weeks, and the second one is often older */
const LOOK_BACK_DAYS = 45
/** Suggestions are about what is new */
const NEW_DAYS = 10
const MAX_LISTED = 400
/** Shorter than this is a summary, however it is stored */
export const FULL_CHARS = 1_800
const MAX_CHARS = { main: 40_000, nearby: 20_000, links: 6_000 }

export interface Article {
  id: string
  url: string
  /** The site's name in its address */
  label: string
  contributor: string
  title: string
  summary: string
  content: string
  at: Date
}

const daysAgo = (days: number, now = Date.now()) => new Date(now - days * 24 * 60 * 60 * 1000)

/** Published articles read lately, newest first, each address once */
export async function loadArticles(days: number, ids?: string[]): Promise<Article[]> {
  const rows = await db
    .select({ id: inputs.id, url: inputs.feedUrl, contributor: inputs.contributor, summary: inputs.summary, content: inputs.rawContent, createdAt: inputs.createdAt, publishedAt: inputs.publishedAt })
    .from(inputs)
    .where(and(ids ? inArray(inputs.id, ids) : gte(inputs.createdAt, daysAgo(days)), inArray(inputs.source, ARTICLE_SOURCES), eq(inputs.status, 'processed'), isNotNull(inputs.feedUrl)))
    .orderBy(desc(inputs.createdAt))
    .limit(MAX_LISTED)
  const seen = new Set<string>()
  return rows.flatMap(({ url, summary, publishedAt, createdAt, ...row }) => {
    if (!url || !isPublicUrl(url) || seen.has(url)) return []
    seen.add(url)
    const title = row.content.split('\n').find((line) => line.trim())?.trim().slice(0, 200) ?? ''
    return [{ ...row, url, summary: summary ?? '', title, label: new URL(url).hostname.replace(/^www\./, ''), at: publishedAt ?? createdAt }]
  })
}

const toListed = ({ contributor, label, title, summary, at }: Article): ListedArticle => ({ publication: contributor || label, title, summary, date: at.toISOString().slice(0, 10) })

/** What earlier issues in this format were about, so one isn't suggested again */
async function toldLately(): Promise<string[]> {
  const rows = await db
    .select({ topic: sql<string | null>`${syntheses.overview} #>> '{newsletter,issue,topic}'`, headline: sql<string | null>`${syntheses.overview} #>> '{newsletter,issue,headline}'` })
    .from(syntheses)
    .where(sql`${syntheses.overview} #> '{newsletter,issue}' is not null`)
    .orderBy(desc(syntheses.createdAt))
    .limit(12)
  return rows.flatMap(({ topic, headline }) => topic || headline || [])
}

function readJson(text: string): unknown {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The answer held no JSON')
  return JSON.parse(json)
}

const line = z.string().trim().min(1)
const places = z.array(z.number().int()).default([])

const IdeasSchema = z.object({ topics: z.array(z.object({ topic: line, why: line, articles: places })) })

const MAX_IDEAS = 4

/** An idea that names no article is dropped */
export function parseIdeas(answer: string, articles: { id: string }[]): TopicIdea[] {
  return IdeasSchema.parse(readJson(answer))
    .topics.map(({ topic, why, articles: found }) => ({ topic, why, market: [...new Set(found.flatMap((n) => articles[n - 1]?.id ?? []))].slice(0, 4) }))
    .filter(({ market }) => market.length > 0)
    .slice(0, MAX_IDEAS)
}

export interface Voice {
  strategy: string
  wording: string
  covers: string
  publicAbout?: string
}

/** What the next issue could be about. turnedDown: ideas someone has already seen. */
export async function suggestTopics({ strategy, wording, covers, publicAbout }: Voice, provider: LLMProvider, turnedDown: string[] = []): Promise<TopicIdea[]> {
  const [articles, told] = await Promise.all([loadArticles(NEW_DAYS), toldLately()])
  if (articles.length === 0) return []
  const answer = await provider.generateText({
    system: SUGGEST_TOPICS_SYSTEM_PROMPT + newsletterFocusRules(covers) + strategyRules(strategy) + wording,
    prompt: buildSuggestPrompt(articles.map(toListed), publicAbout, told, turnedDown),
    quality: 'best',
  })
  return parseIdeas(answer, articles)
}

const FoundSchema = z.object({ main: places, nearby: places, links: places })

export interface Found {
  main: string[]
  nearby: string[]
  links: string[]
}

/** Each article has one job. chosen: the articles behind an idea that was suggested. The first leads, and none is lost. */
export function parseFound(answer: string, articles: { id: string }[], chosen: string[] = []): Found {
  const found = FoundSchema.parse(readJson(answer))
  const used = new Set<string>()
  const take = (list: string[], most: number) => list.filter((id) => !used.has(id)).slice(0, most).map((id) => (used.add(id), id))
  const ids = (list: number[]) => [...new Set(list.flatMap((n) => articles[n - 1]?.id ?? []))]
  const main = take([...new Set([...chosen.slice(0, 1), ...ids(found.main)])], 3)
  const nearby = take(ids(found.nearby), 2)
  const left = take(chosen, 3 - main.length)
  return { main: [...main, ...left], nearby, links: take(ids(found.links), 4) }
}

/** The whole article where it can be had: as stored, or from its own page. A site that turns Distill away leaves the summary. */
export async function readArticle({ url, title, summary, content }: Article, max: number): Promise<{ text: string; full: boolean }> {
  const stored = readableText(content)
  if (stored.length >= FULL_CHARS) return { text: stored.slice(0, max), full: true }
  const page = await readPage(url)
  const found = page ? readableText(articleText(page.html)) : ''
  if (found.length >= FULL_CHARS) return { text: found.slice(0, max), full: true }
  return { text: [stored || title, summary].filter(Boolean).join('\n'), full: false }
}

const WrittenSchema = z.object({
  headline: line,
  preview: z.string().trim().default(''),
  intro: line,
  story: line,
  nearby: z.string().trim().default(''),
  links: z.string().trim().default(''),
  questions: z.array(line).default([]),
})

/** A bracket in an address would end the link early */
const bracketed = (url: string) => url.replace(/\(/g, '%28').replace(/\)/g, '%29')

/** Turns [words](S1) into a link to that article. Any other link or picture the AI wrote becomes its words. */
export function linkSources(text: string, sources: { url: string }[]): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, (_, words: string, to: string) => {
      const source = sources[Number(to.trim().match(/^S(\d+)$/i)?.[1] ?? 0) - 1]
      return source ? `[${words}](${bracketed(source.url)})` : words
    })
    .replace(/\s?\[S\d+\]/g, '')
    .replace(/(?<!\]\()https?:\/\/\S+/g, '')
}

/** Readers can always get to the story behind this one, also when the AI forgot to link it */
export function creditStory(story: string, sources: { url: string; title: string; label: string }[]): string {
  const missing = sources.filter(({ url }) => !story.includes(`(${bracketed(url)})`))
  if (missing.length === 0) return story
  return `${story}\n\n*Read the original: ${missing.map(({ url, title, label }) => `[${(title || label).replace(/[[\]*_\\]/g, '')}](${bracketed(url)})`).join(', ')}*`
}

/** The same with either kind of quote mark, dash or space */
const level = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').toLowerCase()
const figures = (text: string) => text.replace(/(\d)[,\u202f](?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []

/** Figures and quotes in the text that no article holds, as a person would look for them. A wrong number is the mistake readers remember. */
export function unsourced(text: string, readings: string[]): string[] {
  const words = plainWords(text).replace(/^\s*\d+\.\s/gm, '')
  const all = level(readings.join('\n'))
  const known = new Set(figures(all))
  const found = new Set<string>()
  for (const [whole, quote] of words.matchAll(/[\u201c"]([^\u201c\u201d"\n]{3,400})[\u201d"]/g)) {
    if (quote.trim().split(/\s+/).length >= 3 && !all.includes(level(quote).replace(/[.,!?;:]+$/, '').trim())) found.add(whole)
  }
  for (const [whole] of words.matchAll(/[$\u00a3\u20ac]?\d[\d,.]*(?:\s?(?:%|million|billion|k|m|bn)\b|%)?/gi)) {
    const shown = whole.replace(/[.,]+$/, '')
    if (figures(shown).some((n) => !known.has(n))) found.add(shown)
  }
  return [...found]
}

/** From the topic a person chose. idea: the suggestion it came from, whose articles are used first. */
export async function writeTopicIssue(topic: string, { strategy, wording, covers, publicAbout }: Voice, provider: LLMProvider, chosen: string[] = []): Promise<Omit<TopicIssue, 'signoff'>> {
  const articles = await loadArticles(LOOK_BACK_DAYS)
  // One behind a suggestion may have dropped off the end of a long list
  const missing = chosen.filter((id) => !articles.some((a) => a.id === id))
  if (missing.length > 0) articles.push(...(await loadArticles(LOOK_BACK_DAYS, missing)))
  if (articles.length === 0) throw new TopicError("Distill hasn't read any articles lately, so there is nothing to write from. Check your sources, or add an article by hand.")

  const byId = new Map(articles.map((a) => [a.id, a]))
  const known = chosen.filter((id) => byId.has(id))
  const found = parseFound(
    await provider.generateText({ system: FIND_ARTICLES_SYSTEM_PROMPT + subjectRules(covers), prompt: buildFindPrompt(topic, articles.map(toListed), publicAbout, known.map((id) => articles.findIndex((a) => a.id === id) + 1)), quality: 'best' }),
    articles,
    known,
  )
  if (found.main.length === 0) throw new TopicError(`Distill hasn't read an article about "${topic}" in the last ${LOOK_BACK_DAYS} days. To add one, choose Add Feedback on the front page and paste it as a news article. Or choose another topic.`)

  const readings: (Reading & { article: Article })[] = await Promise.all(
    (['main', 'nearby', 'links'] as const).flatMap((role) =>
      found[role].map(async (id) => {
        const article = byId.get(id)!
        return { role, article, publication: article.contributor || article.label, title: article.title, ...(await readArticle(article, MAX_CHARS[role])) }
      }),
    ),
  )
  const written = WrittenSchema.parse(
    readJson(await provider.generateText({ system: WRITE_TOPIC_SYSTEM_PROMPT + subjectRules(covers) + strategyRules(strategy) + wording, prompt: buildWritePrompt(topic, readings, publicAbout), quality: 'deep' })),
  )

  const sources: TopicSource[] = readings.map(({ article, full, role }) => ({ id: article.id, url: article.url, label: article.label, title: article.title, full, ...(role === 'links' ? { link: true } : {}) }))
  const words: Omit<TopicWords, 'signoff' | 'moment'> = {
    headline: plainWords(written.headline),
    preview: plainWords(written.preview),
    intro: plainWords(linkSources(written.intro, sources)),
    story: creditStory(linkSources(written.story, sources), sources.slice(0, found.main.length)),
    // Without an article there is nothing it could be based on
    nearby: found.nearby.length > 0 ? linkSources(written.nearby, sources) : '',
    links: found.links.length > 0 ? linkSources(written.links, sources) : '',
  }
  const now = new Date().toISOString()
  return {
    topic,
    ...words,
    moment: '',
    ...(await draw(words, wording, provider)),
    questions: written.questions.slice(0, 4),
    market: [...new Set(sources.map((s) => s.id))],
    sources,
    check: unsourced(Object.values(words).join('\n\n'), readings.map(({ text, title }) => `${title}\n${text}`)),
    by: 'distill',
    writtenAt: now,
    savedAt: now,
  }
}

/** The words still stand without a picture, and a person can add one */
export async function draw({ headline, story }: Pick<TopicWords, 'headline' | 'story'>, wording: string, provider: LLMProvider, last?: TopicIssue['graphic']): Promise<Pick<TopicIssue, 'graphic'>> {
  try {
    const graphic = (await chooseGraphics([{ title: headline, what: plainWords(story), why: '' }], provider, { wording, most: 1, last })).get(0)
    return graphic ? { graphic } : {}
  } catch (err) {
    console.error('[topic] choosing a drawing failed:', err instanceof Error ? err.message : err)
    return {}
  }
}
