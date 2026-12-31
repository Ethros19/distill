import { and, desc, eq, gte, ilike, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { Marked, type Tokens } from 'marked'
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
  seriesChoiceRules,
  seriesRules,
  subjectRules,
  type ListedArticle,
  type Reading,
  findForThemePrompt,
  suggestThemesPrompt,
  writeThemePrompt,
} from './llm/topic-prompt'
import { newsletterFocusRules, readableText } from './llm/overview-prompt'
import { topicsOf } from './newsletter-page'
import { isPublicUrl } from './public-url'
import { articleText, readPage } from './read-page'
import { inputs, syntheses } from './schema'
import type { Series } from './series'
import { ARTICLE_SOURCES } from './source-roles'
import { strategyRules } from './strategy'
import { bracketed, plainWords, type TopicIdea, type TopicIssue, type TopicSource, type TopicWords } from './topic-issue'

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
/** Older ones, or more than fit in that list, that share a word with the topic */
const MAX_MENTIONS = 100
/** Shorter than this is a summary, however it is stored */
export const FULL_CHARS = 1_800
const MAX_CHARS = { main: 40_000, nearby: 20_000, links: 6_000 }
/** The articles an issue is written from. One theme draws on more of them, and needs less of each. */
const MAX_MAIN = 3
const MAX_THEME_MAIN = 6
const THEME_CHARS = 20_000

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

/** Published articles read lately, newest first, each address once. Only these ids, or only those that mention one of these words. */
export async function loadArticles(days: number, { ids, words }: { ids?: string[]; words?: string[] } = {}): Promise<Article[]> {
  const rows = await db
    .select({ id: inputs.id, url: inputs.feedUrl, contributor: inputs.contributor, summary: inputs.summary, content: inputs.rawContent, createdAt: inputs.createdAt, publishedAt: inputs.publishedAt })
    .from(inputs)
    .where(and(ids ? inArray(inputs.id, ids) : gte(inputs.createdAt, daysAgo(days)), words ? or(...words.flatMap((w) => [ilike(inputs.summary, `%${w}%`), ilike(inputs.rawContent, `%${w}%`)])) : undefined, inArray(inputs.source, ARTICLE_SOURCES), eq(inputs.status, 'processed'), isNotNull(inputs.feedUrl)))
    .orderBy(desc(inputs.createdAt))
    .limit(words ? MAX_MENTIONS : MAX_LISTED)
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

export function readJson(text: string): unknown {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The answer held no JSON')
  return JSON.parse(json)
}

const line = z.string().trim().min(1)
const places = z.array(z.number().int()).default([])

const IdeasSchema = z.object({ topics: z.array(z.object({ topic: line, why: line, series: z.number().int().optional().catch(undefined), articles: places })) })

const MAX_IDEAS = 4

/** An idea that names no article is dropped. series: the ids of those it could belong to, in the order the AI had them. */
export function parseIdeas(answer: string, articles: { id: string }[], most = 4, series: string[] = []): TopicIdea[] {
  return IdeasSchema.parse(readJson(answer))
    .topics.map(({ topic, why, series: n, articles: found }) => ({ topic, why, ...withSeries(series.length === 1 ? series[0] : series[(n ?? 0) - 1]), market: [...new Set(found.flatMap((n) => articles[n - 1]?.id ?? []))].slice(0, most) }))
    .filter(({ market }) => market.length > 0)
    .slice(0, Math.max(MAX_IDEAS, series.length * 2))
}

const withSeries = (series: string | undefined) => (series ? { series } : {})

export interface Voice {
  strategy: string
  wording: string
  covers: string
  publicAbout?: string
}

/** What the next issue could be about. turnedDown: ideas someone has already seen. weeks: how many the issue covers. points: how many it makes about one theme, or 0 to tell one story. series: those to suggest for, the one that is due first. */
export async function suggestTopics({ strategy, wording, covers, publicAbout }: Voice, provider: LLMProvider, { turnedDown = [], weeks = 1, points = 0, series = [] }: { turnedDown?: string[]; weeks?: number; points?: number; series?: Series[] } = {}): Promise<TopicIdea[]> {
  const [articles, told] = await Promise.all([loadArticles(NEW_DAYS + (weeks - 1) * 7), toldLately()])
  if (articles.length === 0) return []
  const answer = await provider.generateText({
    system: (points ? suggestThemesPrompt(points) : SUGGEST_TOPICS_SYSTEM_PROMPT) + seriesChoiceRules(series) + newsletterFocusRules(covers) + strategyRules(strategy) + wording,
    prompt: buildSuggestPrompt(articles.map(toListed), publicAbout, told, turnedDown),
    quality: 'best',
  })
  return parseIdeas(answer, articles, points ? MAX_THEME_MAIN : undefined, series.map((s) => s.id))
}

const FoundSchema = z.object({ main: places, nearby: places, links: places })

export interface Found {
  main: string[]
  nearby: string[]
  links: string[]
}

/** Each article has one job. chosen: the articles behind an idea that was suggested. The first leads, and none is lost. */
export function parseFound(answer: string, articles: { id: string }[], chosen: string[] = [], most = MAX_MAIN): Found {
  const found = FoundSchema.parse(readJson(answer))
  const used = new Set<string>()
  const take = (list: string[], most: number) => list.filter((id) => !used.has(id)).slice(0, most).map((id) => (used.add(id), id))
  const ids = (list: number[]) => [...new Set(list.flatMap((n) => articles[n - 1]?.id ?? []))]
  const main = take([...new Set([...chosen.slice(0, 1), ...ids(found.main)])], most)
  const nearby = take(ids(found.nearby), 2)
  const left = take(chosen, most - main.length)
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

export const WrittenSchema = z.object({
  headline: line,
  preview: z.string().trim().default(''),
  intro: line,
  story: line,
  nearby: z.string().trim().default(''),
  links: z.string().trim().default(''),
  questions: z.array(line).default([]),
})

const markdown = new Marked({ gfm: true, breaks: true })

/** Each link and picture as a reader's mail app would make them, whatever way they were written */
function linksIn(text: string): (Tokens.Link | Tokens.Image)[] {
  const found: (Tokens.Link | Tokens.Image)[] = []
  markdown.walkTokens(markdown.lexer(text), (token) => {
    if (token.type === 'link' || token.type === 'image') found.push(token as Tokens.Link | Tokens.Image)
  })
  return found
}

/** Turns [words](S1) into a link to that article. Anything else that would become a link or a picture loses its address: articles are written by others, and the AI may repeat what is in them. */
export function linkSources(text: string, sources: { url: string }[]): string {
  const ours = new Set(sources.map(({ url }) => bracketed(url)))
  let linked = text
    .replace(/\[([^[\]]+)\]\(\s*S(\d+)\s*\)/gi, (_, words: string, n: string) => {
      const source = sources[Number(n) - 1]
      return source ? `[${words}](${bracketed(source.url)})` : words
    })
    .replace(/\s?\[S\d+\]/g, '')
  // Taking one apart can bring out another inside it
  for (let left = 10; left > 0; left--) {
    const strays = linksIn(linked).filter((l) => l.type === 'image' || !ours.has(l.href))
    if (strays.length === 0) return linked
    // An address by itself has no words worth keeping
    for (const { raw, text: words } of strays) linked = linked.replace(raw, () => (raw.includes('[') ? words : ''))
  }
  // Without these characters nothing can be a link
  return linked.replace(/[[\]<>@]|https?:\/\/|www\./gi, '')
}

/** Readers can always get to the story behind this one, also when the AI forgot to link it */
export function creditStory(story: string, sources: { url: string; title: string; label: string }[]): string {
  const missing = sources.filter(({ url }) => !story.includes(`(${bracketed(url)})`))
  if (missing.length === 0) return story
  return `${story}\n\n*Read the original: ${missing.map(({ url, title, label }) => `[${(title || label).replace(/[[\]*_\\]/g, '')}](${bracketed(url)})`).join(', ')}*`
}

/** The same with either kind of quote mark, dash or space */
const level = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').toLowerCase()

const SCALES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, b: 1e9, billion: 1e9 }
const FIGURE = /([$\u00a3\u20ac]?)(\d[\d,]*(?:\.\d+)?)(?:\s?(%|percent\b|per cent\b)|\s?(thousand|million|billion|bn|mn|k|m|b)\b)?/gi
/** "6 to 10%" and "$1-2 million" give the first number the second one's unit */
const RANGE = /^\s?(?:-|to|and)\s?[$\u00a3\u20ac]?\d[\d,]*(?:\.\d+)?\s?(%|percent\b|per cent\b|thousand\b|million\b|billion\b|bn\b|mn\b)/i

/** Each figure with its unit, so $5 million isn't $5 billion and 40% isn't 40 people */
function figures(text: string): { shown: string; key: string }[] {
  const plain = text.replace(/[\u2010-\u2015]/g, '-').replace(/(\d)\u202f(?=\d{3})/g, '$1,')
  return [...plain.matchAll(FIGURE)].map((match) => {
    const [whole, , digits, percent, scale] = match
    const unit = (percent ?? scale ?? plain.slice(match.index + whole.length).match(RANGE)?.[1] ?? '').toLowerCase()
    const value = Number(digits.replace(/,/g, '')) * (SCALES[unit] ?? 1)
    return { shown: whole.trim().replace(/,$/, ''), key: `${Number(value.toPrecision(12))}${/^(%|per)/.test(unit) ? '%' : ''}` }
  })
}

/** Figures and quotes in the text that no article holds, as a person would look for them. A wrong number is the mistake readers remember. */
export function unsourced(text: string, readings: string[]): string[] {
  const words = plainWords(text).replace(/^\s*\d+\.\s/gm, '')
  const source = readings.join('\n')
  const all = level(source)
  const known = new Set(figures(source).map(({ key }) => key))
  const found = new Set<string>()
  for (const [whole, quote] of words.matchAll(/[\u201c"]([^\u201c\u201d"\n]{3,400})[\u201d"]/g)) {
    if (quote.trim().split(/\s+/).length >= 3 && !all.includes(level(quote).replace(/[.,!?;:]+$/, '').trim())) found.add(whole)
  }
  for (const { shown, key } of figures(words)) if (!known.has(key)) found.add(shown)
  return [...found]
}

/** From the topic a person chose. chosen: the articles behind the suggestion it came from, which are used first. points: how many to make about it, or 0 to tell one story. */
export async function writeTopicIssue(topic: string, { strategy, wording, covers, publicAbout }: Voice, provider: LLMProvider, chosen: string[] = [], points = 0, series?: Series): Promise<Omit<TopicIssue, 'signoff'>> {
  const mentioned = [...topicsOf(topic)].slice(0, 6)
  const [newest, mentions] = await Promise.all([loadArticles(LOOK_BACK_DAYS), mentioned.length > 0 ? loadArticles(LOOK_BACK_DAYS, { words: mentioned }) : []])
  const articles = [...newest, ...mentions.filter((m) => !newest.some((a) => a.id === m.id || a.url === m.url))]
  // One behind a suggestion may have dropped off the end of a long list
  const missing = chosen.filter((id) => !articles.some((a) => a.id === id))
  if (missing.length > 0) articles.push(...(await loadArticles(LOOK_BACK_DAYS, { ids: missing })))
  if (articles.length === 0) throw new TopicError("Distill hasn't read any articles lately, so there is nothing to write from. Check your sources, or add an article by hand.")

  const byId = new Map(articles.map((a) => [a.id, a]))
  const known = chosen.filter((id) => byId.has(id))
  const found = parseFound(
    await provider.generateText({ system: (points ? findForThemePrompt(points) : FIND_ARTICLES_SYSTEM_PROMPT) + subjectRules(covers) + seriesRules(series), prompt: buildFindPrompt(topic, articles.map(toListed), publicAbout, known.map((id) => articles.findIndex((a) => a.id === id) + 1)), quality: 'best' }),
    articles,
    known,
    points ? MAX_THEME_MAIN : MAX_MAIN,
  )
  // Everything about the theme is in its points
  if (points) found.nearby = []
  if (found.main.length === 0) throw new TopicError(`Distill hasn't read an article about "${topic}" in the last ${LOOK_BACK_DAYS} days. To add one, choose Add Feedback on the front page and paste it as a news article, with its link. Or choose another topic.`)

  const readings: (Reading & { article: Article })[] = await Promise.all(
    (['main', 'nearby', 'links'] as const).flatMap((role) =>
      found[role].map(async (id) => {
        const article = byId.get(id)!
        return { role, article, publication: article.contributor || article.label, title: article.title, ...(await readArticle(article, points && role === 'main' ? THEME_CHARS : MAX_CHARS[role])) }
      }),
    ),
  )
  const written = WrittenSchema.parse(
    readJson(await provider.generateText({ system: (points ? writeThemePrompt(points) : WRITE_TOPIC_SYSTEM_PROMPT) + subjectRules(covers) + seriesRules(series) + strategyRules(strategy) + wording, prompt: buildWritePrompt(topic, readings, publicAbout), quality: 'deep' })),
  )

  const sources = readings.map(({ article, full, role }) => sourceOf(article, full, role === 'links'))
  const main = sources.slice(0, found.main.length)
  const story = linkSources(written.story, sources)
  // The points link to the articles they rest on, and one that wasn't needed isn't named
  const credited = points > 0 && main.some(({ url }) => story.includes(`(${bracketed(url)})`))
  const words: Omit<TopicWords, 'signoff' | 'moment'> = {
    headline: plainWords(written.headline),
    preview: plainWords(written.preview),
    intro: plainWords(linkSources(written.intro, sources)),
    story: credited ? story : creditStory(story, main),
    // Without an article there is nothing it could be based on
    nearby: found.nearby.length > 0 ? linkSources(written.nearby, sources) : '',
    links: found.links.length > 0 ? linkSources(written.links, sources) : '',
  }
  return { ...(await finish({ topic, words, questions: written.questions, sources, readings, wording, provider })), ...withSeries(series?.id) }
}

export const sourceOf = ({ id, url, label, title }: Article, full: boolean, link: boolean): TopicSource => ({ id, url, label, title, full, ...(link ? { link: true } : {}) })

/** The words as an issue, with a picture and what a person should check. readings: everything the AI could take a fact from. */
export async function finish({ topic, words, questions, sources, readings, wording, provider }: {
  topic: string
  words: Omit<TopicWords, 'signoff' | 'moment'>
  questions: string[]
  sources: TopicSource[]
  readings: { title: string; text: string }[]
  wording: string
  provider: LLMProvider
}): Promise<Omit<TopicIssue, 'signoff'>> {
  const now = new Date().toISOString()
  return {
    topic,
    ...words,
    moment: '',
    ...(await draw(words, wording, provider)),
    questions: questions.slice(0, 4),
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
