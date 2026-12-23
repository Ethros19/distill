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
