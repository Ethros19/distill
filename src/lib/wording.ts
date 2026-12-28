import { z } from 'zod'

/**
 * Preferred words and spelling, for everything Distill writes. Kept to a choice and short
 * swaps, not free text, so it has no room for opinions. Safe to import from client components.
 */

export const SPELLINGS = { any: 'No preference', american: 'American', british: 'British' } as const
export type Spelling = keyof typeof SPELLINGS

export const WORD_MAX = 60
export const SWAPS_MAX = 50
const word = z.string().trim().min(1).max(WORD_MAX).regex(/^[^\r\n]*$/)

export const WordingSchema = z.object({
  spelling: z.enum(Object.keys(SPELLINGS) as [Spelling, ...Spelling[]]).default('any'),
  swaps: z.array(z.object({ use: word, not: word })).max(SWAPS_MAX).default([]),
})
export type Wording = z.infer<typeof WordingSchema>

/** Goes at the end of a writing prompt */
export function wordingRules({ spelling, swaps }: Wording): string {
  const rules = [
    ...(spelling === 'any' ? [] : [`- Use ${SPELLINGS[spelling]} spelling.`]),
    ...swaps.map((s) => `- Write ${JSON.stringify(s.use)}, not ${JSON.stringify(s.not)}.`),
  ]
  if (rules.length === 0) return ''
  return `

PREFERRED WORDS AND SPELLING. These change only how a word is written, never what you choose, say or conclude:
${rules.join('\n')}
- Fit each word to its sentence, such as its plural. Apart from the words listed here, keep names, direct quotes, ids and JSON keys exactly as they are. Keep the original word where the preferred one would change the meaning.`
}
