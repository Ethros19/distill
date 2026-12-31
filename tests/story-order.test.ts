import { beforeEach, describe, expect, it, vi } from 'vitest'

const { state } = vi.hoisted(() => ({
  state: { items: [] as Record<string, unknown>[], shown: 3, updates: [] as { overview: { queryChunks: unknown[] } }[], lost: false, newsletter: {} as object, generateText: vi.fn() },
}))

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => Object.assign(Promise.resolve([]), { orderBy: () => ({ limit: async () => [{ id: 'run-1', overview: { newsletter: { headline: 'H', intro: 'I', items: state.items, also: [{ text: 'Extra', market: [] }], ...state.newsletter } } }] }) }) }) }),
    update: () => ({ set: (value: (typeof state.updates)[number]) => ({ where: () => ({ returning: async () => (state.lost ? [] : (state.updates.push(value), [{ id: 'run-1' }])) }) }) }),
  },
}))
vi.mock('@/lib/product-pages', () => ({ helpPages: async () => [] }))
vi.mock('@/lib/weekly-email', () => ({ buildLetters: vi.fn(), pageOf: async () => null, getEmailDesign: async () => ({ newsletter: { pictures: true, help: true, stories: state.shown, also: false }, look: { color: '#4338ca' } }) }))

vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText: state.generateText }) }))
vi.mock('@/lib/strategy-settings', () => ({ getStrategy: async () => 'Be direct' }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => 'British' }))

import { changePicture, cutStory, getStoryPictures, orderStories, rewriteOpening } from '@/lib/newsletter'

const story = (title: string, more = {}) => ({ title, what: 'w', why: 'y', market: [], ...more })
const email = (...titles: string[]) => titles.map((t) => `<h2>${t}</h2>`).join('')
/** The stories as they were saved last */
const saved = () => JSON.parse(state.updates.at(-1)!.overview.queryChunks.find((c) => typeof c === 'string' && c.startsWith('[')) as string) as { title: string; written: number; photo?: string }[]

beforeEach(() => {
  state.items = [story('A'), story('B & co', { photo: 'b'.repeat(32) }), story('C'), story('Not shown')]
  state.shown = 3
  state.updates = []
  state.lost = false
  state.newsletter = {}
  state.generateText.mockReset().mockResolvedValue('{"headline": "New H", "intro": "New I"}')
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
    expect(await getStoryPictures(null)).toMatchObject({ stories: [{ id: 1 }, { id: 2 }, { id: 3 }], opening: 'first', stale: false })
    state.items = [story('C', { written: 3 }), story('A', { written: 1 }), story('B', { written: 2 })]
    expect(await getStoryPictures(null)).toMatchObject({ stories: [{ id: 3 }, { id: 1 }, { id: 2 }], opening: 'other' })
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

describe('the opening', () => {
  const written = () => JSON.parse(state.updates.at(-1)!.overview.queryChunks.find((c) => typeof c === 'string' && c.includes('openingFor')) as string)
  beforeEach(() => {
    state.items = [story('C', { written: 3 }), story('A', { written: 1 }), story('B', { written: 2 }), story('Not shown', { written: 4 })]
  })

  it('is written for the story that leads, from what the email shows', async () => {
    await rewriteOpening('https://d.example')
    expect(written()).toEqual({ headline: 'New H', intro: 'New I', openingFor: 3, openingWithout: [] })
    const { system, prompt } = state.generateText.mock.calls[0][0]
    expect(prompt).toMatch(/1\. C[^]*2\. A[^]*3\. B/)
    expect(prompt).not.toMatch(/Not shown|Extra|turned this one down/)
    expect(system).toMatch(/Be direct[^]*British/)
  })

  it('is written differently when the last one did not suit', async () => {
    state.newsletter = { openingFor: 3 }
    expect(await getStoryPictures(null)).toMatchObject({ opening: 'again' })
    await rewriteOpening('https://d.example')
    expect(state.generateText.mock.calls[0][0].prompt).toMatch(/turned this one down[^]*"headline":"H"/)
  })

  it('no longer suits when yet another story leads, also the first one', async () => {
    state.newsletter = { openingFor: 3 }
    state.items = [story('A', { written: 1 }), story('C', { written: 3 })]
    expect(await getStoryPictures(null)).toMatchObject({ opening: 'other' })
  })

  it('stays as it was when the AI fails or the stories moved meanwhile', async () => {
    state.generateText.mockResolvedValueOnce('{"headline": ""}')
    await expect(rewriteOpening('https://d.example')).rejects.toThrow()
    expect(state.updates).toEqual([])
    state.lost = true
    await expect(rewriteOpening('https://d.example')).rejects.toThrow('Reload')
  })
})

describe('cutting a story', () => {
  /** What was saved last, as the page would read it next */
  const apply = () => {
    const { items, ...rest } = JSON.parse(state.updates.at(-1)!.overview.queryChunks.find((c) => typeof c === 'string' && c.startsWith('{"')) as string)
    if (items) state.items = items
    state.newsletter = { ...state.newsletter, ...rest }
  }
  const titles = () => state.items.map((s) => s.title)

  it('takes it out of everything that is published, and can put it back where it was', async () => {
    await cutStory(2, 'B & co', true)
    apply()
    expect(titles()).toEqual(['A', 'C', 'Not shown'])
    expect(await getStoryPictures(email('A', 'B &amp; co', 'C'))).toMatchObject({ cut: [{ id: 2, title: 'B & co' }], stale: true, opening: 'cut' })
    await cutStory(2, 'B & co', false)
    apply()
    expect(titles()).toEqual(['A', 'B & co', 'C', 'Not shown'])
    expect(state.items[1]).toEqual(story('B & co', { photo: 'b'.repeat(32), written: 2 }))
    expect(await getStoryPictures(null)).toMatchObject({ cut: [], opening: 'first' })
  })

  it('keeps it out of the new opening, without showing the AI the old one', async () => {
    state.newsletter = { openingFor: 1 }
    await cutStory(2, 'B & co', true)
    apply()
    await rewriteOpening('https://d.example')
    expect(state.generateText.mock.calls[0][0].prompt).not.toMatch(/B & co|turned this one down/)
    apply()
    expect(await getStoryPictures(null)).toMatchObject({ opening: 'again' })
    await cutStory(3, 'C', true)
    apply()
    expect(await getStoryPictures(null)).toMatchObject({ opening: 'cut' })
  })

  it('asks for a new opening when the first story is cut', async () => {
    await cutStory(1, 'A', true)
    apply()
    expect(await getStoryPictures(null)).toMatchObject({ opening: 'other' })
  })

  it('refuses the last story, and one that is no longer there', async () => {
    await expect(cutStory(1, 'Another', true)).rejects.toThrow('Reload')
    await expect(cutStory(1, 'A', false)).rejects.toThrow('Reload')
    state.items = [story('A')]
    await expect(cutStory(1, 'A', true)).rejects.toThrow('only story left')
    expect(state.updates).toEqual([])
  })
})
