import { z } from 'zod'
import type { LLMProvider } from './llm/provider'
import { CONNECT_SYSTEM_PROMPT, OVERVIEW_SYSTEM_PROMPT, buildConnectPrompt, buildOverviewPrompt } from './llm/overview-prompt'
import type { SynthesisInput } from './llm/types'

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

/** Null when there is no market input to report on */
export async function writeOverview(
  input: { market: SynthesisInput[]; inside: SynthesisInput[]; about?: string; productContext?: string; alreadyTold?: string[] },
  provider: LLMProvider,
): Promise<Overview | null> {
  const { inside, ...news } = input
  if (news.market.length === 0) return null
  const overview = parseOverview(
    await provider.generateText({ system: OVERVIEW_SYSTEM_PROMPT, prompt: buildOverviewPrompt(news), quality: 'deep' }),
    news.market,
  )
  if (inside.length === 0 || overview.items.length === 0) return overview
  try {
    const answer = await provider.generateText({
      system: CONNECT_SYSTEM_PROMPT,
      prompt: buildConnectPrompt(overview.items, inside),
      quality: 'best',
    })
    return { ...overview, items: applyConnections(overview.items, answer, inside) }
  } catch (err) {
    // The news still stands without the links
    console.error('[overview] connecting to calls failed:', err instanceof Error ? err.message : err)
    return overview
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
