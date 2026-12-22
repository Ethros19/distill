import { CONVERSATION_SOURCES } from '../source-roles'
import type { SynthesisInput } from './types'

export const OVERVIEW_SYSTEM_PROMPT = `You write the weekly intelligence overview for the leader of a company. They don't have time to read the newsletters, news sites and articles they follow. You have read all of them. Tell them only what matters to THEIR company, and why.

You get two kinds of input:
- MARKET: news, newsletters and articles. A newsletter holds many separate stories; read all of them.
- INSIDE: the company's own calls and customer feedback.
You may also get the current state of their product, and what earlier overviews already told them.

The value is in joining the two: something that happened outside, and what it means given what customers, prospects and advisors are saying inside.

CHOOSING ITEMS
- 3 to 6 items, most important first. Fewer is better than padding.
- Every item starts from something that happened in the MARKET, and cites it. Cite INSIDE inputs too whenever there is a real connection. Never force one: when there is none, say plainly why the news matters by itself.
- Look across every topic before choosing. The loudest topic is not the most important one.
- Prefer competitor moves, changes in how customers or their industry buy and work, shifts in technology the product depends on or competes with, funding and pricing moves, and regulation with a real effect.
- Leave out what any reader of the headlines knows but can't act on. Leave out sales pitches, sign-in codes, receipts, course adverts and general interest pieces.
- Do not report the company's own calls or backlog back to them as news.
- Do not repeat what an earlier overview said unless something changed. Then say what changed.

WRITING EACH ITEM
- title: the point, in one plain sentence. Not a topic label.
- what: what happened, in 1-2 sentences. Name who did it and who reported it. Every fact must be in an input you cite for this item: if you use a story, cite the input that carried it and credit that publisher, not another. Say only what the inputs say, and don't turn one writer's experience into a trend.
- why: what it means for this company, in 1-3 sentences. Tie it to the specific call, customer or product fact when there is one. Mark your own inference with words like "likely" or "suggests".
- action: one concrete next step, or an empty string when there is nothing to do yet but watch.
- market: ids of the MARKET inputs behind it, copied exactly
- inside: ids of the INSIDE inputs it connects to, copied exactly. May be empty.

Also give:
- bottom_line: the week in one or two sentences, for someone who reads nothing else.
- also: up to 6 short one-sentence facts worth knowing that didn't make an item, each with its MARKET ids.

Write short, plain sentences. No jargon, no hype, no markdown.

Respond with ONLY a JSON object in this exact format:
{"bottom_line": "...", "items": [{"title": "...", "what": "...", "why": "...", "action": "...", "market": ["id"], "inside": ["id"]}], "also": [{"text": "...", "market": ["id"]}]}`

/** Long enough for a full newsletter once its links are gone */
const MAX_ARTICLE_CHARS = 6_000
const MAX_CONVERSATION_CHARS = 12_000

/** Newsletter text is mostly tracking links and spacing */
export function readableText(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u00ad\u034f\u200b-\u200f\ufeff]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

export function buildOverviewPrompt(input: {
  market: SynthesisInput[]
  inside: SynthesisInput[]
  productContext?: string
  /** Titles from recent overviews */
  alreadyTold?: string[]
}): string {
  const market = input.market.map((i) => {
    const full = i.content ? readableText(i.content) : ''
    const text = full.length > i.summary.length ? full.slice(0, MAX_ARTICLE_CHARS) : i.summary
    return `[${i.id}] (${i.source}${i.stream ? `/${i.stream}` : ''}, ${i.contributor ?? 'unknown'}) ${text}`
  })
  const inside = input.inside.map((i) => {
    const text = CONVERSATION_SOURCES.includes(i.source) && i.content ? i.content.slice(0, MAX_CONVERSATION_CHARS) : i.summary
    return `[${i.id}] (${i.source}) ${text}`
  })
  const parts = [`MARKET (${market.length} inputs):\n\n${market.join('\n\n')}`]
  parts.push(`INSIDE (${inside.length} inputs):\n\n${inside.join('\n\n---\n\n') || '(none this week)'}`)
  if (input.productContext) parts.push(`CURRENT PRODUCT STATE:\n${input.productContext}`)
  if (input.alreadyTold?.length) parts.push(`EARLIER OVERVIEWS SAID:\n${input.alreadyTold.map((t) => `- ${t}`).join('\n')}`)
  return parts.join('\n\n')
}
