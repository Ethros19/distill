import { describe, it, expect, vi } from 'vitest'
import type { LLMProvider } from '@/lib/llm/provider'
import { liveFeatures } from '@/lib/live-features'
import { overviewToMarkdown, parseNewsletter, parseOverview, writeOverview } from '@/lib/overview'
import { buildOverviewPrompt, readableText } from '@/lib/llm/overview-prompt'
import { wordingRules } from '@/lib/wording'

const input = (id: string, extra = {}) => ({ id, summary: `Summary ${id}`, type: 'observation', themes: [], urgency: 1, source: 'rss', ...extra })
const item = (market: string[], inside: string[] = []) => ({ title: 'T', what: 'W', why: 'Y', action: '', market, inside })

const answer = JSON.stringify({
  bottom_line: 'B',
  items: [item(['m1', 'nope']), item(['m2']), item(['i1']), item([])],
  also: [{ text: 'A', market: ['m1'] }, { text: 'No source', market: [] }],
})
const market = [input('m1'), input('m2')]
const inside = [input('i1', { source: 'granola', content: 'A secret call' })]

it('drops made-up sources, and anything left without a market source', () => {
  const overview = parseOverview(`Here it is: ${answer}`, market)
  expect(overview.items).toEqual([item(['m1']), item(['m2'])])
  expect(overview.also).toHaveLength(1)
})

describe('writeOverview', () => {
  const letter = JSON.stringify({
    headline: 'H',
    intro: 'I',
    items: [{ item: 2, title: 'T2', what: 'W2', why: 'Y2' }, { item: 9, title: 'Invented', what: 'W', why: 'Y' }],
    also: [{ item: 3, text: 'A' }],
  })
  const run = async (second: () => Promise<string>, third: () => Promise<string> = async () => letter) => {
    const generateText = vi.fn().mockResolvedValueOnce(answer).mockImplementationOnce(second).mockImplementationOnce(third)
    const overview = await writeOverview({ market, inside, productContext: 'Secret plan', about: 'Secret about', publicAbout: 'Acme', earlier: null }, { generateText } as unknown as LLMProvider)
    return { overview: overview!, generateText }
  }

  it('chooses the news without seeing the calls, and keeps items no call mentions', async () => {
    const { overview, generateText } = await run(async () =>
      JSON.stringify({ connections: [{ item: 2, why: 'Said on a call', action: 'Reply', inside: ['i1', 'fake'] }, { item: 1, why: 'X', action: '', inside: ['fake'] }] }),
    )
    expect(generateText.mock.calls[0][0].prompt).not.toContain('A secret call')
    expect(generateText.mock.calls[1][0].prompt).toContain('A secret call')
    expect(overview.items).toEqual([item(['m1']), { ...item(['m2'], ['i1']), why: 'Said on a call', action: 'Reply' }])
  })

  it('writes the newsletter from the news alone', async () => {
    const { overview, generateText } = await run(async () => '{"connections": []}')
    const { system, prompt } = generateText.mock.calls[2][0]
    expect(system).toContain('newsletter')
    expect(prompt).toContain('Acme')
    expect(prompt).not.toMatch(/[Ss]ecret/)
    expect(overview.newsletter).toEqual({
      headline: 'H',
      intro: 'I',
      items: [{ title: 'T2', what: 'W2', why: 'Y2', market: ['m2'] }],
      also: [{ text: 'A', market: ['m1'] }],
    })
  })

  it("gives the strategy to the newsletter's words only, and the wording to all of it", async () => {
    const generateText = vi.fn().mockResolvedValueOnce(answer).mockResolvedValueOnce('{"connections": []}').mockResolvedValueOnce(letter)
    const wording = wordingRules({ spelling: 'british', swaps: [{ use: 'delegates', not: 'attendees' }] })
    await writeOverview({ market, inside, strategy: 'We write for bakers.', wording, earlier: null }, { generateText } as unknown as LLMProvider)
    const all = generateText.mock.calls.map(([c]) => `${c.system}${c.prompt}`)
    expect(all.map((text) => /bakers|STRATEGY/.test(text))).toEqual([false, false, true, false])
    for (const text of all) expect(text).toMatch(/British spelling[\s\S]*Write "delegates", not "attendees"/)
  })

  it('writes no newsletter in a week without an issue, and tells its news in the next one', async () => {
    const quiet = vi.fn().mockResolvedValueOnce(answer).mockResolvedValue('{"connections": []}')
    const earlier = (await writeOverview({ market: [input('e1')], inside: [] }, { generateText: vi.fn().mockResolvedValue(JSON.stringify({ bottom_line: 'B', items: [{ ...item(['m1']), title: 'From last week' }, { ...item(['e1']), title: 'From last week', what: 'Old news' }], also: [] })) } as unknown as LLMProvider))!
    expect(earlier).not.toHaveProperty('newsletter')
    expect(earlier.items).toHaveLength(1)
    await writeOverview({ market, inside }, { generateText: quiet } as unknown as LLMProvider)
    expect(quiet.mock.calls.map(([c]) => c.prompt).join('')).not.toContain('Old news')

    const generateText = vi.fn().mockResolvedValueOnce(answer).mockResolvedValueOnce('{"connections": []}').mockResolvedValue(JSON.stringify({ headline: 'H', intro: 'I', items: [{ item: 3, title: 'T3', what: 'W3', why: 'Y3' }], also: [] }))
    // What a call added to that week's news stays with the team
    Object.assign(earlier.items[0], { why: 'Said on a call', action: 'Reply to them', inside: ['i9'] })
    const overview = (await writeOverview({ market, inside, earlier }, { generateText } as unknown as LLMProvider))!
    expect(generateText.mock.calls[2][0].prompt).toContain('Old news')
    expect(generateText.mock.calls[2][0].prompt).not.toMatch(/Said on a call|Reply to them/)
    // The newsletter links to where the older story came from, and the team's own overview stays about this week
    expect(overview.newsletter!.items).toEqual([{ title: 'T3', what: 'W3', why: 'Y3', market: ['e1'] }])
    expect(overview.items.map((i) => i.market)).toEqual([['m1'], ['m2']])
  })

  it('keeps the overview when the newsletter fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { overview } = await run(async () => '{"connections": []}', async () => 'not json')
    expect(overview.newsletter).toBeNull()
    expect(overview.items).toHaveLength(2)
  })

  it('keeps the news when connecting fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { overview } = await run(async () => { throw new Error('down') })
    expect(overview.items).toEqual([item(['m1']), item(['m2'])])
  })
})

describe('how the product helps', () => {
  const context = 'Acme makes ovens. We compete with Rivalo.\n\n## Baking\n- Oven timers \u2713\n- Secret steam mode \u2717 (planned)\n- Dough alerts (beta) \u2713\n\nQuotes\n- **Quotes** from an email \u2713\nInternal: we lose deals on price'

  it('takes only what is marked as released', () => {
    expect(liveFeatures(context)).toEqual(['Baking: Oven timers', 'Quotes: Quotes from an email'])
    expect(liveFeatures('We make ovens.')).toEqual([])
    expect(liveFeatures()).toEqual([])
  })

  it('gives the writer released features and nothing else from Product Context', async () => {
    const generateText = vi.fn().mockResolvedValueOnce(answer).mockResolvedValueOnce('{"connections": []}').mockResolvedValueOnce('{}')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await writeOverview({ market, inside, productContext: context, earlier: null }, { generateText } as unknown as LLMProvider)
    const { system, prompt } = generateText.mock.calls[2][0]
    expect(system).toContain('"help"')
    expect(prompt).toContain('1. Baking: Oven timers')
    expect(prompt).not.toMatch(/Secret|Dough|Rivalo|lose deals/)
  })

  it('keeps help only when it rests on a real feature, for two stories at most', () => {
    const story = (item: number, help?: unknown) => ({ item, title: 'T', what: 'W', why: 'Y', help })
    const help = (...features: number[]) => ({ text: 'We help', features })
    const read = (...items: object[]) => parseNewsletter(JSON.stringify({ headline: 'H', intro: 'I', items }), [{ market: [] }, { market: [] }, { market: [] }], ['a', 'b']).items.map((i) => i.help)
    expect(read(story(1, help(1)), story(2, help(3)), story(3, help()))).toEqual(['We help', undefined, undefined])
    expect(read(story(1, help(1)), story(2, help(2)), story(3, help(1)))).toEqual(['We help', 'We help', undefined])
    expect(read(story(1, 'odd'), story(2, null), story(3))).toEqual([undefined, undefined, undefined])
    expect(parseNewsletter(JSON.stringify({ headline: 'H', intro: 'I', items: [story(1, help(2, 1))] }), [{ market: [] }], ['a', 'b']).items[0].helpFrom).toEqual(['b', 'a'])
  })
})

describe('buildOverviewPrompt', () => {
  it('reads newsletters in full, without their links', () => {
    const content = `First story\n\nhttps://track.example/abc\n${'More detail. '.repeat(10)}Last story`
    const prompt = buildOverviewPrompt({ market: [input('m1', { source: 'email', content })] })
    expect(prompt).toContain('Last story')
    expect(prompt).not.toContain('track.example')
    expect(readableText('a  b\u200b\n\n\nc')).toBe('a b\nc')
  })
})

it('renders Markdown and leaves out an empty next step', () => {
  const md = overviewToMarkdown({ bottomLine: 'B', items: [item(['m1'])], also: [], marketRead: 1 })
  expect(md).toContain('### 1. T')
  expect(md).not.toContain('Next step')
})
