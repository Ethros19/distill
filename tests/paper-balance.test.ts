import { describe, expect, it } from 'vitest'
import { heightOf, inTwo } from '@/lib/paper/balance'

const sentence = (n: number) => `This is sentence number ${n} and it goes on for quite a few more words than that.`
const paragraph = (...numbers: number[]) => numbers.map(sentence).join(' ')
const high = (part: string[]) => part.reduce((sum, text) => sum + heightOf(text), 0)
const LINE = 24

describe('two columns', () => {
  it('end about level when the first paragraphs are the long ones', () => {
    const story = [paragraph(1, 2, 3), paragraph(4, 5, 6, 7), paragraph(8, 9, 10, 11), 'Short.', paragraph(12), 'The end.']
    const [left, right] = inTwo(story)
    expect(Math.abs(high(left) - high(right))).toBeLessThanOrEqual(3 * LINE)
    // Half the paragraphs on each side, as it was, is far off
    expect(high(story.slice(0, 3)) - high(story.slice(3))).toBeGreaterThan(8 * LINE)
  })

  it('keep every word, in order', () => {
    const story = [paragraph(1, 2, 3, 4, 5), 'Short.']
    const [left, right] = inTwo(story)
    expect([...left, ...right].join(' ')).toBe(story.join(' '))
    expect(left).toHaveLength(1)
    expect(right).toHaveLength(2)
  })

  it('go on in the other column between sentences only', () => {
    const [left, right] = inTwo([paragraph(1, 2, 3, 4)])
    expect(left.at(-1)).toMatch(/\.$/)
    expect(right[0]).toMatch(/^This/)
  })

  it.each(['They asked what the old man on the other side thought of it, and Dr. Smith of Acme said that it was going to take a very long time', 'The price of the whole thing went up again last night, to about $1.5 million for a hall that seats four hundred people at most', 'It is all one sentence that goes on and on without an end, so that it can only stay together in the one column that it is in'])('leave "%s" whole', (text) => {
    expect(inTwo([text], 1000)).toEqual([[text], []])
  })

  it('leave paragraphs whole when that is level enough', () => {
    const story = [paragraph(1, 2, 3), paragraph(4, 5, 6)]
    expect(inTwo(story)).toEqual([[story[0]], [story[1]]])
  })

  it('make room for what comes under the story', () => {
    const story = [paragraph(1, 2), paragraph(3, 4), paragraph(5, 6), paragraph(7, 8)]
    expect(inTwo(story)[0].length).toBeLessThan(inTwo(story, 250)[0].length + 1)
    expect(inTwo(story, 250)[0].join(' ').length).toBeGreaterThan(inTwo(story)[0].join(' ').length)
  })

  it('carry a list on with its next item, and cut no bold word in two', () => {
    const items = Array.from({ length: 6 }, (_, i) => `${i + 1}. ${sentence(i)}`)
    const [left, right] = inTwo([items.join('\n')], 0, true)
    expect([...left, ...right].join('\n')).toBe(items.join('\n'))
    expect(left[0].split('\n')).toHaveLength(3)
    expect(right[0]).toMatch(/^4\. /)
    const bold = `**${paragraph(1, 2, 3, 4)}**`
    expect(inTwo([bold], 1000, true)).toEqual([[bold], []])
  })

  it('has an answer for an empty story', () => expect(inTwo([])).toEqual([[], []]))
})
