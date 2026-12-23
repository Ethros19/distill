import { z } from 'zod'
import type { LLMProvider } from './llm/provider'
import {
  CONNECT_SYSTEM_PROMPT,
  NEWSLETTER_SYSTEM_PROMPT,
  OVERVIEW_SYSTEM_PROMPT,
  buildConnectPrompt,
  buildNewsletterPrompt,
  buildOverviewPrompt,
} from './llm/overview-prompt'
import type { SynthesisInput } from './llm/types'
import { strategyRules } from './strategy'

/** The front page: what happened outside, and what it means for this company */
export interface OverviewItem {
  title: string
  what: string
  why: string
  action: string
  /** Input ids */
  market: string[]
  inside: string[]
}

export interface Overview {
  bottomLine: string
  items: OverviewItem[]
  also: { text: string; market: string[] }[]
  /** How many market inputs were read */
  marketRead: number
  /** The same news for people outside the company. Null when writing it failed. */
  newsletter?: Newsletter | null
}

/** Safe to publish: written from the news alone, never from calls or company plans */
export interface Newsletter {
  headline: string
  intro: string
  items: { title: string; what: string; why: string; market: string[] }[]
  also: { text: string; market: string[] }[]
  /** Set when it was written again after the weekly run */
  rewrittenAt?: string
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
  items: z.array(z.object({ item: z.number().int(), title: line, what: line, why: line })),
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
      .map((item) => ({ ...item, market: keepKnown(item.market, market), inside: [] }))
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
    return { ...item, why: found.why, action: found.action || item.action, inside: known }
  })
}

/** Stories are numbered as in newsletterStories. One that matches no story is dropped. */
export function parseNewsletter(text: string, stories: { market: string[] }[]): Newsletter {
  const { headline, intro, items, also } = NewsletterSchema.parse(readJson(text))
  const traced = <T extends { item: number }>(list: T[]) =>
    list.flatMap(({ item, ...rest }) => (stories[item - 1] ? [{ ...rest, market: stories[item - 1].market }] : []))
  const newsletter = { headline, intro, items: traced(items), also: traced(also) }
  if (newsletter.items.length === 0) throw new Error('The newsletter had no stories')
  return newsletter
}

/** Only what happened. Titles, reasons and next steps were written for the company's leader. */
const newsletterStories = (overview: Overview) => [
  ...overview.items.map(({ what, market }) => ({ text: what, market })),
  ...overview.also,
]

/** wording comes from wordingRules */
export async function writeNewsletter(overview: Overview, publicAbout: string | undefined, { strategy, wording }: { strategy: string; wording: string }, provider: LLMProvider): Promise<Newsletter> {
  const stories = newsletterStories(overview)
  const answer = await provider.generateText({
    system: NEWSLETTER_SYSTEM_PROMPT + strategyRules(strategy) + wording,
    prompt: buildNewsletterPrompt(stories.map((s) => s.text), publicAbout),
    quality: 'best',
  })
  return parseNewsletter(answer, stories)
}

async function tryNewsletter(...args: Parameters<typeof writeNewsletter>): Promise<Newsletter | null> {
  try {
    return await writeNewsletter(...args)
  } catch (err) {
    console.error('[overview] newsletter failed:', err instanceof Error ? err.message : err)
    return null
  }
}

/** Null when there is no market input to report on */
export async function writeOverview(
  input: { market: SynthesisInput[]; inside: SynthesisInput[]; about?: string; publicAbout?: string; productContext?: string; alreadyTold?: string[]; strategy?: string; wording?: string },
  provider: LLMProvider,
): Promise<Overview | null> {
  const { inside, publicAbout, strategy = '', wording = '', ...news } = input
  if (news.market.length === 0) return null
  const overview = parseOverview(
    await provider.generateText({ system: OVERVIEW_SYSTEM_PROMPT + wording, prompt: buildOverviewPrompt(news), quality: 'deep' }),
    news.market,
  )
  if (overview.items.length === 0) return overview
  const [items, newsletter] = await Promise.all([
    connect(overview.items, inside, wording, provider),
    tryNewsletter(overview, publicAbout, { strategy, wording }, provider),
  ])
  return { ...overview, items, newsletter }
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
