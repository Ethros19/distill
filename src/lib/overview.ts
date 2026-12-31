import { z } from 'zod'
import { liveFeatures } from './live-features'
import type { LLMProvider } from './llm/provider'
import {
  CONNECT_SYSTEM_PROMPT,
  NEWSLETTER_HELP_RULES,
  NEWSLETTER_SYSTEM_PROMPT,
  OPENING_SYSTEM_PROMPT,
  newsletterFocusRules,
  OVERVIEW_SYSTEM_PROMPT,
  buildConnectPrompt,
  buildNewsletterPrompt,
  buildOpeningPrompt,
  buildOverviewPrompt,
} from './llm/overview-prompt'
import type { SynthesisInput } from './llm/types'
import type { Graphic } from './story-graphic'
import { chooseGraphics } from './choose-graphics'
import { strategyRules } from './strategy'
import type { Format, TopicIdea, TopicIssue } from './topic-issue'

/** The front page: what happened outside, and what it means for this company */
export interface OverviewItem {
  title: string
  what: string
  why: string
  action: string
  /** Input ids */
  market: string[]
  inside: string[]
  /** Ids of the team's own documents that the next step uses */
  documents?: string[]
}

/** The AI sometimes writes "(none)" where it was asked for nothing */
export const realStep = (action: string) => (/^\W*(?:none|n\/a)\W*$/i.test(action) ? '' : action)

export interface Overview {
  bottomLine: string
  items: OverviewItem[]
  also: { text: string; market: string[] }[]
  /** How many market inputs were read */
  marketRead: number
  /** The same news for people outside the company. Null when writing it failed, and missing in a week without an issue. */
  newsletter?: Newsletter | null
}

export interface NewsletterStory {
  title: string
  what: string
  why: string
  /** How the company's own product does this job. Only where a released feature does. */
  help?: string
  /** The released features that help rests on, to find the page that shows them */
  helpFrom?: string[]
  /** A drawing that makes the story's point, on the few it suits */
  graphic?: Graphic
  /** The id of a picture someone added, which shows in place of any other */
  photo?: string
  /** Its place when it was written, from 1. Set once someone changes the order or cuts a story. */
  written?: number
  market: string[]
}

/** Safe to publish: written from the news and released features, never from calls or company plans */
export interface Newsletter {
  headline: string
  intro: string
  items: NewsletterStory[]
  /** Stories someone decided against, kept apart so nothing publishes them. at: where each was, to put it back. */
  cut?: (NewsletterStory & { at: number })[]
  also: { text: string; market: string[] }[]
  /** Set when it was written again after the weekly run */
  rewrittenAt?: string
  /** Where the story that the subject and opening start with was written, from 1. Set once they are written again for another one. */
  openingFor?: number
  /** The stories, by where they were written, that were already cut when the opening was written again */
  openingWithout?: number[]
  /** What goes out this week. The survey is always written, so changing it takes nothing away. Missing on one from before there was a choice, which is a survey. */
  format?: Format
  /** What an issue about one story could be about */
  topics?: TopicIdea[]
  /** The issue about one story, once someone has chosen it */
  issue?: TopicIssue
}

const line = z.string().trim().min(1)
const ids = z.array(z.string()).default([])
const OverviewSchema = z.object({
  bottom_line: line,
  items: z.array(z.object({ title: line, what: line, why: line, action: z.string().trim().default(''), market: ids })),
  also: z.array(z.object({ text: line, market: ids })).default([]),
})
const ConnectionsSchema = z.object({
  connections: z.array(z.object({ item: z.number().int(), why: line, action: z.string().trim().default(''), inside: ids })),
})
const NewsletterSchema = z.object({
  headline: line,
  intro: line,
  items: z.array(z.object({ item: z.number().int(), title: line, what: line, why: line, help: z.object({ text: line, features: z.array(z.number().int()) }).nullish().catch(null) })),
  also: z.array(z.object({ item: z.number().int(), text: line })).default([]),
})

function readJson(text: string): unknown {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The overview answer held no JSON')
  return JSON.parse(json)
}

const keepKnown = (list: string[], inputs: SynthesisInput[]) =>
  [...new Set(list)].filter((id) => inputs.some((input) => input.id === id))

/** Read the chosen news. Anything that can't be traced to a market input is dropped. */
export function parseOverview(text: string, market: SynthesisInput[]): Overview {
  const parsed = OverviewSchema.parse(readJson(text))
  return {
    bottomLine: parsed.bottom_line,
    items: parsed.items
      .map((item) => ({ ...item, action: realStep(item.action), market: keepKnown(item.market, market), inside: [] }))
      .filter((item) => item.market.length > 0),
    also: parsed.also
      .map((fact) => ({ ...fact, market: keepKnown(fact.market, market) }))
      .filter((fact) => fact.market.length > 0),
    marketRead: market.length,
  }
}

/** Add what the calls say. Items, their order and their facts stay as they were. */
export function applyConnections(items: OverviewItem[], text: string, inside: SynthesisInput[]): OverviewItem[] {
  const { connections } = ConnectionsSchema.parse(readJson(text))
  return items.map((item, i) => {
    const found = connections.find((c) => c.item === i + 1)
    const known = found ? keepKnown(found.inside, inside) : []
    if (!found || known.length === 0) return item
    return { ...item, why: found.why, action: realStep(found.action) || item.action, inside: known }
  })
}

const MAX_HELP = 2

/** Stories are numbered as in newsletterStories. One that matches no story is dropped, and so is help that names no released feature. */
export function parseNewsletter(text: string, stories: { market: string[] }[], features: string[] = []): Newsletter {
  const { headline, intro, items, also } = NewsletterSchema.parse(readJson(text))
  const traced = <T extends { item: number }>(list: T[]) =>
    list.flatMap(({ item, ...rest }) => (stories[item - 1] ? [{ ...rest, market: stories[item - 1].market }] : []))
  let helped = 0
  const checked = traced(items).map(({ help, ...item }) => {
    const real = help && help.features.length > 0 && help.features.every((n) => features[n - 1]) && helped < MAX_HELP
    if (real) helped++
    return real ? { ...item, help: help.text, helpFrom: help.features.map((n) => features[n - 1]) } : item
  })
  const newsletter = { headline, intro, items: checked, also: traced(also) }
  if (newsletter.items.length === 0) throw new Error('The newsletter had no stories')
  return newsletter
}

/** Only the subject and opening, for the stories as they are ordered now. last: one that was turned down. */
export async function writeOpening({ items, also }: Pick<Newsletter, 'items' | 'also'>, { strategy, wording, last }: { strategy: string; wording: string; last?: { headline: string; intro: string } }, provider: LLMProvider): Promise<{ headline: string; intro: string }> {
  const answer = await provider.generateText({
    system: OPENING_SYSTEM_PROMPT + strategyRules(strategy) + wording,
    prompt: buildOpeningPrompt(items, also.map((fact) => fact.text), last),
    quality: 'best',
  })
  return NewsletterSchema.pick({ headline: true, intro: true }).parse(readJson(answer))
}

/** Only what happened. Titles, reasons and next steps were written for the company's leader. */
const newsletterStories = (overview: Overview) => [
  ...overview.items.map(({ what, market }) => ({ text: what, market })),
  ...overview.also,
]

/** wording comes from wordingRules */
export async function writeNewsletter(overview: Overview, publicAbout: string | undefined, { strategy, wording, productContext, covers = '' }: { strategy: string; wording: string; productContext?: string; covers?: string }, provider: LLMProvider): Promise<Newsletter> {
  const stories = newsletterStories(overview)
  const features = liveFeatures(productContext)
  const answer = await provider.generateText({
    system: NEWSLETTER_SYSTEM_PROMPT + newsletterFocusRules(covers) + (features.length > 0 ? NEWSLETTER_HELP_RULES : '') + strategyRules(strategy) + wording,
    prompt: buildNewsletterPrompt(stories.map((s) => s.text), publicAbout, features),
    quality: 'best',
  })
  const newsletter = parseNewsletter(answer, stories, features)
  try {
    const graphics = await chooseGraphics(newsletter.items, provider, { wording })
    return { ...newsletter, items: newsletter.items.map((item, i) => (graphics.has(i) ? { ...item, graphic: graphics.get(i) } : item)) }
  } catch (err) {
    // The words still stand without pictures, and a person can ask for one later
    console.error('[overview] choosing drawings failed:', err instanceof Error ? err.message : err)
    return newsletter
  }
}

async function tryNewsletter(...args: Parameters<typeof writeNewsletter>): Promise<Newsletter | null> {
  try {
    return await writeNewsletter(...args)
  } catch (err) {
    console.error('[overview] newsletter failed:', err instanceof Error ? err.message : err)
    return null
  }
}

/** The news of the weeks since the last issue, this week's first. earlier: from a week without an issue of its own. */
export const withEarlier = (overview: Overview, earlier: Overview | null): Overview =>
  earlier ? { ...overview, items: [...overview.items, ...earlier.items], also: [...overview.also, ...earlier.also] } : overview

/** Null when there is no market input to report on. earlier: undefined in a week without an issue, which then has no newsletter. */
export async function writeOverview(
  input: { market: SynthesisInput[]; inside: SynthesisInput[]; about?: string; publicAbout?: string; productContext?: string; alreadyTold?: string[]; strategy?: string; wording?: string; covers?: string; earlier?: Overview | null },
  provider: LLMProvider,
): Promise<Overview | null> {
  const { inside, publicAbout, strategy = '', wording = '', covers, earlier, ...news } = input
  if (news.market.length === 0) return null
  const overview = parseOverview(
    await provider.generateText({ system: OVERVIEW_SYSTEM_PROMPT + wording, prompt: buildOverviewPrompt(news), quality: 'deep' }),
    news.market,
  )
  if (overview.items.length === 0) return overview
  const [items, newsletter] = await Promise.all([
    connect(overview.items, inside, wording, provider),
    earlier === undefined ? undefined : tryNewsletter(withEarlier(overview, earlier), publicAbout, { strategy, wording, productContext: news.productContext, covers }, provider),
  ])
  return { ...overview, items, ...(newsletter === undefined ? {} : { newsletter }) }
}

async function connect(items: OverviewItem[], inside: SynthesisInput[], wording: string, provider: LLMProvider): Promise<OverviewItem[]> {
  if (inside.length === 0) return items
  try {
    const answer = await provider.generateText({
      system: CONNECT_SYSTEM_PROMPT + wording,
      prompt: buildConnectPrompt(items, inside),
      quality: 'best',
    })
    return applyConnections(items, answer, inside)
  } catch (err) {
    // The news still stands without the links
    console.error('[overview] connecting to calls failed:', err instanceof Error ? err.message : err)
    return items
  }
}

/** Plain version for the email, chat, history and the MCP server */
export function overviewToMarkdown(overview: Overview): string {
  const lines = [overview.bottomLine]
  overview.items.forEach((item, i) => {
    lines.push(`### ${i + 1}. ${item.title}`, item.what, `**Why it matters:** ${item.why}`)
    if (item.action) lines.push(`**Next step:** ${item.action}`)
  })
  if (overview.also.length > 0) {
    lines.push('### Also worth knowing', ...overview.also.map((fact) => fact.text))
  }
  return lines.join('\n\n')
}
