import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { helpPages } = vi.hoisted(() => ({ helpPages: vi.fn() }))
vi.mock('@/lib/product-pages', () => ({ helpPages }))

import { GET } from '@/app/email-graphic/[file]/route'
import { chooseGraphics } from '@/lib/choose-graphics'
import { readDesign } from '@/lib/email-design'
import type { LLMProvider } from '@/lib/llm/provider'
import { GraphicSchema, describeGraphic, isTrueTo, type Graphic } from '@/lib/story-graphic'
import { MAX_PICTURES, graphicPath, readGraphicFile, storyExtras } from '@/lib/story-pictures'

const share: Graphic = { kind: 'share', percent: 10, label: 'of its use is left' }
const swap: Graphic = { kind: 'swap', not: { icon: 'ticket', label: 'Prices' }, but: { icon: 'user', label: 'People', rising: true } }
const sum: Graphic = { kind: 'sum', parts: [{ op: '+', icon: 'users', label: 'Guests' }, { op: '-', icon: 'user-x', label: 'No-shows' }], result: { icon: 'gift', label: 'Gifts' } }
const figure: Graphic = { kind: 'figure', figure: '$2.4m', label: 'raised', icon: 'banknote' }

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret')
  helpPages.mockReset().mockResolvedValue([])
})
afterEach(() => vi.unstubAllEnvs())

describe('what a drawing may say', () => {
  it('only holds numbers from its story', () => {
    expect(isTrueTo(share, 'It is used at 10% of its original level')).toBe(true)
    expect(isTrueTo(share, 'Down to 10 per cent')).toBe(true)
    expect(isTrueTo(share, 'We asked 10 people, and 110% agreed')).toBe(false)
    expect(isTrueTo(figure, 'It raised $2.4m')).toBe(true)
    expect(isTrueTo(figure, 'It raised $24m')).toBe(false)
    expect(isTrueTo({ ...figure, figure: '1,000' }, 'nearly 1000 enquiries')).toBe(true)
    expect(isTrueTo(swap, 'No numbers here')).toBe(true)
  })
  it('is described for people who can\u2019t see it', () => {
    expect(describeGraphic(sum)).toBe('Guests, minus No-shows, gives Gifts.')
    expect(describeGraphic(share)).toBe('10% of its use is left')
  })
  it('refuses unknown icons and words that are too long', () => {
    expect(GraphicSchema.safeParse({ ...figure, icon: 'dragon' }).success).toBe(false)
    expect(GraphicSchema.safeParse({ ...figure, label: 'x'.repeat(61) }).success).toBe(false)
  })
})

describe('chooseGraphics', () => {
  const stories = [{ title: 'A', what: 'Use fell to 10%.', why: '' }, { title: 'B', what: 'b', why: '' }, { title: 'C', what: 'c', why: '' }]
  const choose = (drawings: unknown, options = {}) => {
    const generateText = vi.fn().mockResolvedValue(JSON.stringify({ drawings }))
    return { generateText, chosen: chooseGraphics(stories, { generateText } as unknown as LLMProvider, options) }
  }
  it('keeps sound drawings, two at most, one for each story', async () => {
    const { chosen } = choose([{ story: 9, drawing: swap }, { story: 2, drawing: share }, { story: 3, drawing: { kind: 'pie' } }, { story: 1, drawing: share }, { story: 1, drawing: swap }, { story: 2, drawing: swap }, { story: 3, drawing: sum }])
    expect([...(await chosen)]).toEqual([[0, share], [1, swap]])
  })
  it('says what was turned down', async () => {
    const { generateText, chosen } = choose([], { most: 1, last: swap })
    expect((await chosen).size).toBe(0)
    expect(generateText.mock.calls[0][0].prompt).toMatch(/one story at most[\s\S]*turned this drawing down: \{"kind":"swap"/)
  })
})

describe('the address of a drawing', () => {
  const file = (path: string | null) => path!.replace('/email-graphic/', '')
  it('can be read back, and not changed or made up', () => {
    const real = file(graphicPath(swap, '#d6fd28'))
    expect(readGraphicFile(real)).toEqual({ graphic: swap, color: '#d6fd28' })
    const [data, signature] = real.split('.')
    const other = file(graphicPath(share, '#d6fd28')).split('.')[0]
    for (const bad of [`${other}.${signature}.png`, `${data}.${'a'.repeat(32)}.png`, `${data}.png`, `${data}.${signature}.svg`, `${data}.${signature}`, '', 'x']) expect(readGraphicFile(bad)).toBeNull()
  })
  it('needs a secret', () => {
    const real = file(graphicPath(swap, '#d6fd28'))
    vi.stubEnv('BETTER_AUTH_SECRET', '')
    expect(graphicPath(swap, '#d6fd28')).toBeNull()
    expect(readGraphicFile(real)).toBeNull()
  })
  it.each([swap, share, sum, figure])('gives a picture: $kind', async (graphic) => {
    const res = await GET(new Request('https://d.example'), { params: Promise.resolve({ file: file(graphicPath(graphic, '#4338ca')) }) })
    expect(res.headers.get('cache-control')).toContain('immutable')
    expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString()).toBe('PNG')
  })
  it('gives nothing for a made-up one', async () => {
    expect((await GET(new Request('https://d.example'), { params: Promise.resolve({ file: 'a.b.png' }) })).status).toBe(404)
  })
})

describe('storyExtras', () => {
  const story = (graphic?: Graphic, photo?: string) => ({ title: 't', what: 'w', why: 'y', market: [], graphic, photo })
  const design = (newsletter = {}) => readDesign(JSON.stringify({ newsletter }))
  const kinds = async (items: ReturnType<typeof story>[], set = {}) => (await storyExtras({ items }, design(set), 'https://d.example')).map((e) => e.picture?.kind)
  const product = { name: 'Quotes', url: 'https://a.example/q', picture: 'f'.repeat(32) }

  it('shows the product in place of a drawing, and three pictures at most', async () => {
    helpPages.mockResolvedValue([undefined, product, undefined, undefined, product])
    expect(await kinds([story(swap), story(swap), story(), story(share), story()])).toEqual(['drawn', 'product', undefined, undefined, 'product'])
    expect(MAX_PICTURES).toBe(3)
    const extras = await storyExtras({ items: [story(), story()] }, design(), 'https://d.example')
    expect(extras[1]).toEqual({ page: product.url, picture: { kind: 'product', src: `https://d.example/product-picture/${product.picture}`, alt: 'Quotes' } })
  })
  it('shows a picture someone added before any other, and counts it', async () => {
    const id = 'a'.repeat(32)
    helpPages.mockResolvedValue([product, product])
    expect(await kinds([story(), story(undefined, id), story(swap), story(share), story(undefined, id)])).toEqual(['product', 'photo', undefined, undefined, 'photo'])
    const [first] = await storyExtras({ items: [story(swap, id)] }, design(), 'https://d.example')
    expect(first).toEqual({ page: product.url, picture: { kind: 'photo', src: `https://d.example/product-picture/${id}`, alt: 'Picture: t' } })
    expect(await kinds([story(undefined, id)], { pictures: false })).toEqual([undefined])
  })
  it('follows the email settings', async () => {
    helpPages.mockResolvedValue([product])
    expect(await kinds([story(swap)], { pictures: false })).toEqual([undefined])
    expect(await kinds([story(swap)], { help: false })).toEqual(['drawn'])
    expect(await kinds([story(), story(swap)], { stories: 1 })).toEqual(['product'])
  })
})
