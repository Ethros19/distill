/** Splits a story over two columns that end at about the same height */

/** A column of the paper: its letters to a line, the height of a line, and the space under a paragraph. An email can't measure itself, so the height is a close guess. */
const LETTERS = 41
const LINE = 24
const GAP = 11
/** The large first letter pushes the lines beside it in, by about this many letters in all */
const INITIAL = 18
/** A piece shorter than this looks lost at the top or foot of a column */
const LEAST = 40
/** A full stop here doesn't end a sentence */
const SHORT = /(?:^|[\s(“"])(?:Mr|Mrs|Ms|Dr|Prof|St|Gen|Sen|Rep|vs|No|Inc|Ltd|Co|Corp|Jr|Sr|(?:\p{L}\.)+\p{L}|\p{Lu})\.$/u

const linesOf = (text: string, letters = LETTERS) => {
  let [lines, used] = [1, 0]
  for (const { length } of text.split(' ')) {
    if (used > 0 && used + 1 + length > letters) [lines, used] = [lines + 1, length]
    else used += (used > 0 ? 1 : 0) + length
  }
  return lines
}

/** Starts an item of a list */
const ITEM = /^(?:[-*+]|\d+[.)]) /
/** The letters of Markdown that aren't printed */
const shown = (text: string) => text.replace(/\]\([^)]*\)/g, '').replace(/\*\*|\\(?=\W)/g, '')

/** How high a paragraph is in one column, in pixels. A list has a line break after each item, and less room for its words. */
export const heightOf = (text: string) => shown(text).split('\n').reduce((sum, line) => sum + linesOf(line, ITEM.test(line) ? LETTERS - 3 : LETTERS), 0) * LINE + GAP

/** Every place where a paragraph can go on in the next column: only between sentences, so that it also reads well on a phone, where the columns are under each other. A list goes on with its next item. */
function breaksIn(text: string, rich: boolean): number[] {
  if (rich && ITEM.test(text)) return [...text.matchAll(/\n(?=(?:[-*+]|\d+[.)]) )/g)].map((m) => m.index)
  // A bold word or a link must not be cut in two, and a quote or heading stays whole
  if (rich && /[\\`*_[\]<>~#\n]/.test(text)) return []
  const ends = [...text.matchAll(/[.!?…]["”’')\]]*(?= \S)/gu)].map((m) => m.index + m[0].length)
  return ends.filter((at) => at >= LEAST && text.length - at > LEAST && !SHORT.test(text.slice(0, at)) && !(rich && /^(?:[-+]|\d+[.)]) /.test(text.slice(at + 1))))
}

/** below: how high what comes under the last paragraph is. rich: the paragraphs are Markdown. Every word stays, in order. */
export function inTwo(paragraphs: string[], below = 0, rich = false): [string[], string[]] {
  const high = (part: string[], from: number) => part.reduce((sum, text, i) => sum + (from + i === 0 ? linesOf(`${'x'.repeat(INITIAL)}${text}`) * LINE + GAP : heightOf(text)), 0)
  let best: { split: [string[], string[]]; off: number } | null = null
  const offer = (left: string[], right: string[], from: number, extra: number) => {
    const off = Math.abs(high(left, 0) - high(right, from) - below) + extra
    if (!best || off < best.off) best = { split: [left, right], off }
  }
  paragraphs.forEach((text, i) => {
    const [before, after] = [paragraphs.slice(0, i), paragraphs.slice(i + 1)]
    // A paragraph stays whole unless that leaves more than a line of space
    for (const at of breaksIn(text, rich)) offer([...before, text.slice(0, at)], [text.slice(at + 1), ...after], i + 1, LINE)
    if (after.length > 0 || below > 0) offer([...before, text], after, i + 1, 0)
  })
  return best ? (best as { split: [string[], string[]] }).split : [paragraphs, []]
}
