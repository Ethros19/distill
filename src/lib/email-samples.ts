import type { NewsletterContent, SignalsContent } from './digest'

/** Shown in previews and tests until the first weekly run. Never sent to the list. */

const periodStart = new Date('2026-01-05T12:00:00Z')
const periodEnd = new Date('2026-01-12T12:00:00Z')

export const SAMPLE_NEWSLETTER: NewsletterContent = {
  periodStart,
  periodEnd,
  newsletter: {
    headline: 'Sample: your first headline goes here',
    intro: 'This is sample text. Your own newsletter appears here after the first weekly synthesis.',
    items: [
      { title: 'A story from your market', what: 'A short account of what happened, crediting who reported it.', why: 'What it means for people in your industry.', help: 'How your product does this job, on the stories it answers.', market: ['sample'] },
      { title: 'A second story', what: 'Another short account, so you can see the spacing.', why: 'Another reason to care.', graphic: { kind: 'swap', not: { icon: 'file-text', label: 'Not another wall of text' }, but: { icon: 'lightbulb', label: 'A drawing that makes the point', rising: false } }, market: [] },
    ],
    also: [{ text: 'A one-sentence story that is worth knowing.', market: [] }],
  },
  links: new Map([['sample', { url: 'https://example.com', label: 'example.com' }]]),
}

export const SAMPLE_SIGNALS: SignalsContent = {
  periodStart,
  periodEnd,
  inputCount: 12,
  overview: {
    bottomLine: 'This is sample text. Your own week in one or two sentences appears here after the first synthesis.',
    items: [{ title: 'A story from your market', what: 'What happened.', why: 'What it means for you, with what people said on calls.', action: 'One concrete next step.', market: [], inside: [] }],
    also: [{ text: 'A short fact worth knowing.', market: [] }],
    marketRead: 9,
  },
  signals: [
    { statement: 'Sample: customers are asking for the same thing', reasoning: 'Why this counts as a signal.', evidence: ['1', '2'], suggested_action: 'What to do about it.', themes: ['sample'], strength: 2, account_count: 2, arr_total: 40_000 },
  ],
}
