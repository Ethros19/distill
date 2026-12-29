import { beforeEach, describe, expect, it, vi } from 'vitest'

const { state } = vi.hoisted(() => ({
  state: { items: [] as Record<string, unknown>[], shown: 3, updates: [] as { overview: { queryChunks: unknown[] } }[], lost: false },
}))

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [{ id: 'run-1', overview: { newsletter: { headline: 'H', intro: 'I', items: state.items, also: [] } } }] }) }) }) }),
    update: () => ({ set: (value: (typeof state.updates)[number]) => ({ where: () => ({ returning: async () => (state.lost ? [] : (state.updates.push(value), [{ id: 'run-1' }])) }) }) }),
  },
}))
vi.mock('@/lib/product-pages', () => ({ helpPages: async () => [] }))
vi.mock('@/lib/weekly-email', () => ({ buildLetters: vi.fn(), getEmailDesign: async () => ({ newsletter: { pictures: true, help: true, stories: state.shown }, look: { color: '#4338ca' } }) }))

import { changePicture, getStoryPictures, orderStories } from '@/lib/newsletter'

const story = (title: string, more = {}) => ({ title, what: 'w', why: 'y', market: [], ...more })
const email = (...titles: string[]) => titles.map((t) => `<h2>${t}</h2>`).join('')
/** The stories as they were saved last */
const saved = () => JSON.parse(state.updates.at(-1)!.overview.queryChunks.find((c) => typeof c === 'string' && c.startsWith('[')) as string) as { title: string; written: number; photo?: string }[]

beforeEach(() => {
  state.items = [story('A'), story('B & co', { photo: 'b'.repeat(32) }), story('C'), story('Not shown')]
  state.shown = 3
  state.updates = []
  state.lost = false
})

describe('the order of the stories', () => {
  it('changes, with each story keeping what is its own and where it was written', async () => {
    await orderStories(['C', 'A', 'B & co'])
    expect(saved().map((s) => [s.title, s.written])).toEqual([['C', 3], ['A', 1], ['B & co', 2], ['Not shown', 4]])
    expect(saved()[2].photo).toBe('b'.repeat(32))
    // And again, from the new order
    state.items = saved()
    await orderStories(['B & co', 'C', 'A'])
    expect(saved().map((s) => s.written)).toEqual([2, 3, 1, 4])
  })

  it('takes two stories with the same title', async () => {
    state.items = [story('A'), story('A'), story('C')]
    await orderStories(['C', 'A', 'A'])
    expect(saved().map((s) => s.written)).toEqual([3, 1, 2])
  })

  it.each([[['C', 'A']], [['C', 'A', 'B & co', 'Not shown']], [['C', 'A', 'A']], [['X', 'Y', 'Z']]])('refuses other stories than the email has: %j', async (titles) => {
    await expect(orderStories(titles)).rejects.toThrow('Reload')
    expect(state.updates).toEqual([])
  })

  it('says so when the stories changed at the same moment', async () => {
    state.lost = true
    await expect(orderStories(['C', 'A', 'B & co'])).rejects.toThrow('Reload')
    await expect(changePicture(0, 'A', 'remove')).rejects.toThrow('Reload')
  })
})

describe('what the page is told', () => {
  it('numbers stories the same wherever they are, and knows when another leads', async () => {
    expect(await getStoryPictures(null)).toMatchObject({ stories: [{ id: 1 }, { id: 2 }, { id: 3 }], newLead: false, stale: false })
    state.items = [story('C', { written: 3 }), story('A', { written: 1 }), story('B', { written: 2 })]
    expect(await getStoryPictures(null)).toMatchObject({ stories: [{ id: 3 }, { id: 1 }, { id: 2 }], newLead: true })
  })

  it('knows when the draft has another order', async () => {
    state.items = [story('A'), story('B & co'), story('C')]
    const stale = async (html: string) => (await getStoryPictures(html))!.stale
    expect(await stale(email('A', 'B &amp; co', 'C'))).toBe(false)
    expect(await stale(email('B &amp; co', 'A', 'C'))).toBe(true)
    // A title changed in Resend
    expect(await stale(email('A', 'Something else', 'C'))).toBe(false)
  })
})
