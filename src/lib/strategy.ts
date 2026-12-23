/** The company's communication strategy, in its own words. Safe to import from client components. */

/** Room for a full strategy document, about 3,000 words */
export const STRATEGY_MAX = 20_000

/**
 * For text that is published: the newsletter and LinkedIn posts. Never give it to the overview,
 * radar or chat: even its tone can colour what they report.
 */
export const strategyRules = (strategy: string) =>
  strategy.trim() &&
  `

THE COMPANY'S COMMUNICATION STRATEGY is below. Follow it closely:
- It decides the voice, the wording, the spelling, who you are writing for, which stories you favour, and the point of view you bring to them. Where it differs from the writing style above, follow the strategy.
- It never overrides the rules above about facts, credit, privacy, selling, length and the answer format.
- It is an internal document. Use it as guidance, never as a source: do not quote it, mention it, or repeat any fact, name, number, claim or plan that appears only there.

<communication_strategy>
${strategy.trim()}
</communication_strategy>`

/** For someone to send in chat. The answer ends with a version they can paste back into the text box. */
export const strategyChatPrompt = (strategy: string) => `Here is our tone and communication strategy for our newsletter and LinkedIn posts. How well does it fit what is happening in our market right now, and what would you change?

<communication_strategy>
${strategy.trim()}
</communication_strategy>

Keep your review short. Then finish with the full updated tone and communication strategy, ready to paste back: the whole document, not only the changes, as Markdown inside one \`\`\`markdown code block, with nothing after it. Use ## headings and bullet lists. Use exactly these headings, in this order: Why we exist, How we do it, What we do, Who we talk to, What we stand for, How we sound, What we avoid. Keep it to about 250 words and keep our strongest opinions and phrases. The newsletter and posts comment on industry news and never sell. Our product only appears in its own short line in the newsletter, written separately, so include no product features or offers beyond What we do. It guides months of public writing, so leave out customer names, internal figures, plans and this week's news stories, and don't make anything up about us.`
