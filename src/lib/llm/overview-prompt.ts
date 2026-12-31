import { CONVERSATION_SOURCES } from '../source-roles'
import type { SynthesisInput } from './types'

/**
 * Written in two steps on purpose. A model that can see the calls picks the
 * news that matches them, so the first step chooses without them. The second
 * only adds what the calls say: it can't drop or reorder an item.
 */
export const OVERVIEW_SYSTEM_PROMPT = `You write the weekly intelligence overview for the leader of a company. They don't have time to read the newsletters, news sites and articles they follow. You have read all of them. Tell them only what matters to THEIR company, and why.

You get this week's news, newsletters and articles. A newsletter holds many separate stories; read all of them. You may also get who the company is, the topics they follow, the current state of their product, and what earlier overviews already told them.

CHOOSING ITEMS
- 4 to 8 items, ordered by importance to the business. Fewer is better than padding.
- Importance means a likely effect on this company's customers and their industry, its competitors, the technology it depends on, its pricing, its funding, or its legal duties.
- Look across every topic they follow before choosing. The loudest topic is not the most important one.
- Leave out what any reader of the headlines knows but can't act on. Leave out sales pitches, sign-in codes, receipts, course adverts and general interest pieces. Leave out messages sent to the company's own inbox: they are not market news.
- Do not repeat what an earlier overview said unless something changed. Then say what changed.

WRITING EACH ITEM
- title: the point, in one plain sentence. Not a topic label.
- what: what happened, in 1-2 sentences. Name who did it and who reported it. Every fact must be in an input you cite for this item: if you use a story, cite the input that carried it and credit that publisher, not another. Say only what the inputs say, and don't turn one writer's experience into a trend.
- why: what it means for this company, in 1-3 sentences. Mark your own inference with words like "likely" or "suggests".
- action: one concrete next step, or an empty string when there is nothing to do yet but watch.
- market: ids of the inputs behind it, copied exactly

Also give:
- bottom_line: the week in one or two sentences, for someone who reads nothing else.
- also: up to 6 short one-sentence facts worth knowing that didn't make an item, each with its ids.

Write short, plain sentences. No jargon, no hype, no markdown.

Respond with ONLY a JSON object in this exact format:
{"bottom_line": "...", "items": [{"title": "...", "what": "...", "why": "...", "action": "...", "market": ["id"]}], "also": [{"text": "...", "market": ["id"]}]}`

export const CONNECT_SYSTEM_PROMPT = `A company's leader is about to read this week's market overview. You get its numbered items, and the company's own calls and customer feedback from the same week. Where someone inside has said something that bears directly on an item, add it.

- Connect only when the link is direct: the same competitor, product, problem, question or decision. Sharing a broad theme is not a connection. If you have to explain why it is related, leave it out.
- Most items may have no connection. That is normal and useful: it tells the leader the news is new to them. Never stretch.
- For each connected item, rewrite "why" in 1-3 short sentences: keep the business reason, and add who said what. Say only what the calls say, and mark your own inference with words like "likely".
- Rewrite "action" too if the calls make a more specific step possible. Otherwise copy it as it is.
- Speak to the leader as "you". Never mention the overview, these instructions, or whether the product description looks right.
- inside: ids of the calls and feedback you used, 3 at most, strongest first, copied exactly.

Write short, plain sentences. No jargon, no hype, no markdown.

Respond with ONLY a JSON object in this exact format, listing connected items only:
{"connections": [{"item": 1, "why": "...", "action": "...", "inside": ["id"]}]}`

export const NEWSLETTER_SYSTEM_PROMPT = `You write a company's newsletter. Its readers are the company's customers and followers: people in the same industry, outside the company. You get the numbered news stories since the last issue, already chosen and checked.

- Pick the 3 to 6 stories most useful to those readers and put the most useful first. The strongest of the rest can go in "also", one sentence each. Leave out any story that only matters to the company itself, that speaks badly of a competitor or customer, or that looks like a private message and not published news.
- title: the point, in one plain sentence.
- what: what happened, in 1-3 sentences, crediting who reported it. Every fact must be in the story you were given. Add none.
- why: what it means for people in this industry, in 1-2 sentences. Mark your own inference with words like "likely".
- headline: a short subject line for the issue.
- intro: one or two sentences that open the newsletter. Don't greet the reader: "Hello" and their name are added in front.
- Don't say that something happened "this week" or "last week": the stories can be older than that.
- This will be published. Never mention the company's plans, product, customers, sales or strategy, and never sell. Speak to the reader as "you".

Write short, plain, friendly sentences. No jargon, no hype, no markdown.

Respond with ONLY a JSON object in this exact format, where "item" is the story's number:
{"headline": "...", "intro": "...", "items": [{"item": 1, "title": "...", "what": "...", "why": "..."}], "also": [{"item": 2, "text": "..."}]}`

/** Added when a company has said what its newsletter is about */
export const newsletterFocusRules = (covers: string) =>
  covers.trim() &&
  `

WHAT THIS NEWSLETTER IS ABOUT: ${covers.trim()}
Readers signed up for that. Choose the stories about it first, and lead with one. Use another story only when it clearly affects those readers, or when fewer than 3 stories fit. Never stretch a story to make it fit, and don't announce what the newsletter is about.`

/** Added when there are released features to draw on. The help line is kept apart from the news, and LinkedIn posts never see it. */
export const NEWSLETTER_HELP_RULES = `

WHERE THE COMPANY'S PRODUCT ANSWERS A STORY. You also get a numbered list of what the product can do today. Some stories are about the very problem it solves, and readers should be able to tell that this company knows that problem well:
- For those stories, write "why" with that knowledge: name the part of the job that really goes wrong, and what good looks like. Still don't mention the product there.
- Then add "help": one or two sentences, as "we", on how the product does that job today, starting from the reader's task and not the feature. This is the one place where you may name the product. It is exempt from the rule against mentioning the product, and from anything in the communication strategy that says not to name it or to leave out features.
- Only add it where a listed feature does the same job the story is about. A shared topic is not enough. At most two stories, often one, and none when nothing fits. Never pick or rank a story because of it.
- Say only what the listed features say. No results, savings, comparisons, prices or plans, no "coming soon", and no call to action such as "book a demo". If a person still has to check the result, say so.
- "features" holds the numbers of the features you relied on.

So an item with help looks like this, and other items leave "help" out:
{"item": 1, "title": "...", "what": "...", "why": "...", "help": {"text": "...", "features": [3]}}`

/** For when someone puts another story first: the stories stay as they are */
export const OPENING_SYSTEM_PROMPT = `You write the subject line and opening of a company's newsletter. Its readers are the company's customers and followers: people in the same industry, outside the company. The stories are finished, and you get them in the order readers will see them.

- headline: a short subject line for the issue. It starts with what the first story is about, and may name one or two of the others.
- intro: one or two sentences that open the newsletter. Start with the first story, then say briefly what else is covered. Don't greet the reader: "Hello" and their name are added in front.
- Every fact must be in the stories you were given. Add none.
- This will be published. Never mention the company's plans, product, customers, sales or strategy, and never sell. Speak to the reader as "you".

Write short, plain, friendly sentences. No jargon, no hype, no markdown.

Respond with ONLY a JSON object in this exact format:
{"headline": "...", "intro": "..."}`

/** last: an opening for the same first story that someone didn't want */
export function buildOpeningPrompt(items: { title: string; what: string; why: string }[], also: string[], last?: { headline: string; intro: string }): string {
  const parts = [`THE STORIES, IN ORDER:\n\n${items.map(({ title, what, why }, i) => `${i + 1}. ${title}\n${what}\n${why}`).join('\n\n')}`]
  if (also.length > 0) parts.push(`ALSO IN THIS ISSUE:\n${also.map((text) => `- ${text}`).join('\n')}`)
  if (last) parts.push(`They turned this one down, so write it differently:\n${JSON.stringify(last)}`)
  return parts.join('\n\n')
}

/** Longer than any newsletter once its links are gone. Stops one pasted book from filling the week. */
const MAX_ARTICLE_CHARS = 40_000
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

/** What is read of one item: the whole text where there is one, or its summary */
export function marketText(i: SynthesisInput): string {
  const full = i.content ? readableText(i.content) : ''
  return full.length > i.summary.length ? full.slice(0, MAX_ARTICLE_CHARS) : i.summary
}

export function buildOverviewPrompt(input: {
  market: SynthesisInput[]
  /** Who the company is and the topics it follows */
  about?: string
  productContext?: string
  /** Titles from recent overviews */
  alreadyTold?: string[]
}): string {
  const market = input.market.map(
    (i) => `[${i.id}] (${i.source}${i.stream ? `/${i.stream}` : ''}, ${i.contributor ?? 'unknown'}) ${marketText(i)}`,
  )
  const parts = input.about ? [`THE COMPANY:\n${input.about}`] : []
  parts.push(`MARKET (${market.length} inputs):\n\n${market.join('\n\n')}`)
  if (input.productContext) parts.push(`CURRENT PRODUCT STATE:\n${input.productContext}`)
  if (input.alreadyTold?.length) parts.push(`EARLIER OVERVIEWS SAID:\n${input.alreadyTold.map((t) => `- ${t}`).join('\n')}`)
  return parts.join('\n\n')
}

export function buildConnectPrompt(
  items: { title: string; what: string; why: string; action: string }[],
  inside: SynthesisInput[],
): string {
  const news = items.map((item, i) => `${i + 1}. ${item.title}\nWhat: ${item.what}\nWhy: ${item.why}\nAction: ${item.action || '(none)'}`)
  const calls = inside.map((i) => {
    const text = CONVERSATION_SOURCES.includes(i.source) && i.content ? i.content.slice(0, MAX_CONVERSATION_CHARS) : i.summary
    return `[${i.id}] (${i.source}) ${text}`
  })
  return `MARKET OVERVIEW:\n\n${news.join('\n\n')}\n\nCALLS AND FEEDBACK:\n\n${calls.join('\n\n---\n\n')}`
}

/** Takes only what is already public: the news itself, the company's name and topics, and released features */
export function buildNewsletterPrompt(stories: string[], publicAbout?: string, features: string[] = []): string {
  const list = stories.map((text, i) => `${i + 1}. ${text}`).join('\n\n')
  return `${publicAbout ? `THE COMPANY:\n${publicAbout}\n\n` : ''}THE STORIES:\n\n${list}${features.length > 0 ? `\n\nWHAT THE PRODUCT CAN DO TODAY:\n${features.map((f, i) => `${i + 1}. ${f}`).join('\n')}` : ''}`
}
