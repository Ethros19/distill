import { z } from 'zod'
import type { LLMProvider } from './llm/provider'
import { OVERVIEW_SYSTEM_PROMPT, buildOverviewPrompt } from './llm/overview-prompt'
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
  items: z.array(z.object({ title: line, what: line, why: line, action: z.string().trim().default(''), market: ids, inside: ids })),
  also: z.array(z.object({ text: line, market: ids })).default([]),
})

/** Read the model's answer. Anything that can't be traced to a market input is dropped. */
export function parseOverview(text: string, market: SynthesisInput[], inside: SynthesisInput[]): Overview {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The overview answer held no JSON')
  const parsed = OverviewSchema.parse(JSON.parse(json))
  const marketIds = new Set(market.map((i) => i.id))
  const insideIds = new Set(inside.map((i) => i.id))
  const keep = (list: string[], known: Set<string>) => [...new Set(list)].filter((id) => known.has(id))
  return {
    bottomLine: parsed.bottom_line,
    items: parsed.items
      .map((item) => ({ ...item, market: keep(item.market, marketIds), inside: keep(item.inside, insideIds) }))
      .filter((item) => item.market.length > 0),
    also: parsed.also
      .map((fact) => ({ ...fact, market: keep(fact.market, marketIds) }))
      .filter((fact) => fact.market.length > 0),
    marketRead: market.length,
  }
}

/** Null when there is no market input to report on */
export async function writeOverview(
  input: { market: SynthesisInput[]; inside: SynthesisInput[]; productContext?: string; alreadyTold?: string[] },
  provider: LLMProvider,
): Promise<Overview | null> {
  if (input.market.length === 0) return null
  const answer = await provider.generateText({
    system: OVERVIEW_SYSTEM_PROMPT,
    prompt: buildOverviewPrompt(input),
    quality: 'deep',
  })
  return parseOverview(answer, input.market, input.inside)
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
