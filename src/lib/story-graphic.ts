import { z } from 'zod'
import { ICON_NAMES } from './graphic-icons'

/** A drawing that explains one newsletter story. The AI chooses the layout and words, and Distill draws it. */

const icon = z.enum(ICON_NAMES)
/** Longer words wouldn't fit the drawing */
const words = (max: number) => z.string().trim().min(1).max(max)

export const GraphicSchema = z.discriminatedUnion('kind', [
  /** This, and not that */
  z.object({ kind: z.literal('swap'), not: z.object({ icon, label: words(36) }), but: z.object({ icon, label: words(36), rising: z.boolean().default(false) }) }),
  /** What to add up, and take away, to get to something */
  z.object({
    kind: z.literal('sum'),
    parts: z.array(z.object({ op: z.enum(['+', '-']), icon, label: words(16) })).min(2).max(4),
    result: z.object({ icon, label: words(22) }),
  }),
  /** So many out of a hundred */
  z.object({ kind: z.literal('share'), percent: z.number().int().min(1).max(99), label: words(60) }),
  /** One number that is the story */
  z.object({ kind: z.literal('figure'), figure: words(10), label: words(60), icon }),
])
export type Graphic = z.infer<typeof GraphicSchema>

/** What it shows, for anyone whose mail app hides pictures or reads them aloud */
export function describeGraphic(g: Graphic): string {
  switch (g.kind) {
    case 'swap': return `${g.not.label}: crossed out. Instead: ${g.but.label}.`
    case 'sum': return `${g.parts.map(({ op, label }, i) => (i === 0 ? label : `${op === '+' ? 'plus' : 'minus'} ${label}`)).join(', ')}, gives ${g.result.label}.`
    case 'share': return `${g.percent}% ${g.label}`
    case 'figure': return `${g.figure} ${g.label}`
  }
}

const numbers = (text: string): string[] => (text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?/g) ?? [])

/** False when the drawing holds a number that the story doesn't */
export function isTrueTo(g: Graphic, story: string): boolean {
  const known = numbers(story)
  if (g.kind === 'share' && !new RegExp(`(?<![\\d.,])${g.percent}\\s?(%|per ?cent)`, 'i').test(story)) return false
  return numbers(describeGraphic(g)).every((n) => known.includes(n))
}
