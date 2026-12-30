import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, runs, generateText, publicLinks, findTags, helpPages, getEmailLogo } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  runs: [] as { id: string; overview: unknown }[],
  generateText: vi.fn(),
  publicLinks: vi.fn(),
  findTags: vi.fn(),
  helpPages: vi.fn(),
  getEmailLogo: vi.fn(),
}))

vi.mock('drizzle-orm', async (original) => ({ ...(await original<object>()), eq: (_column: unknown, value: string) => value }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (key: unknown) =>
          typeof key === 'string'
            ? Object.assign(Promise.resolve(store.has(key) ? [{ value: store.get(key) }] : []), { limit: async () => runs.filter((r) => r.id === key) })
            : { orderBy: () => ({ limit: async () => runs.slice(0, 1) }) },
      }),
    }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme', productContext: 'SECRET ROADMAP' }) }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/product-pages', () => ({ helpPages }))
vi.mock('@/lib/weekly-email', () => ({ publicLinks, getEmailLogo, getEmailDesign: async () => ({ look: { color: '#4f46e5', logo: true }, newsletter: { socials: { linkedin: '' } } }) }))
vi.mock('@/lib/who-to-tag', async (original) => ({ ...(await original<object>()), findTags }))

const draftOf = vi.hoisted(() => ({ run: null as string | null }))
vi.mock('@/lib/page-store', () => ({ draftRun: async () => draftOf.run }))

import { drawLinkedInImage, editLinkedInPost, getLinkedInPosts, writeLinkedInPost } from '@/lib/linkedin-post'

const run = (id: string) => ({
  id,
  overview: {
    bottomLine: 'PRIVATE BOTTOM LINE',
    items: [{ title: 'PRIVATE TITLE', what: 'w', why: 'PRIVATE WHY', action: 'PRIVATE STEP', market: ['a'], inside: ['call-1'] }],
    newsletter: {
      headline: 'H',
      intro: 'I',
      items: [{ title: 'Flour is up', what: 'Prices rose 5%.', why: 'Bread likely costs more.', help: 'PRIVATE PITCH', market: ['a'] }],
      also: [{ text: 'An oven recall.', market: ['b'] }],
    },
  },
})

const image = { figure: '5%', line: 'more for flour', credit: 'Bakery News', photo: 'Your oven' }
const bakery = { name: 'Bakery News', kind: 'page', url: 'https://www.linkedin.com/company/bakery/', found: true }
const oven = { name: 'Oven Digest', kind: 'page', url: 'https://www.linkedin.com/company/oven/', found: true }
const edit = (text: string, color?: string) => ({ text, figure: '6%', line: 'l', color })
const choose = (story: number, synthesisId = 'run-1') => ({ synthesisId, story })

beforeEach(() => {
  store.clear()
  runs.splice(0, runs.length, run('run-1'))
  generateText.mockReset().mockResolvedValue(JSON.stringify({ stories: [2, 2, 9], paragraphs: ['First.', 'Second?'], image }))
  getEmailLogo.mockReset().mockResolvedValue(null)
  helpPages.mockReset().mockResolvedValue([])
  findTags.mockReset().mockResolvedValue(new Map([['a', [bakery]], ['b', [oven]]]))
  publicLinks.mockReset().mockResolvedValue(new Map([['b', { url: 'https://news.example/oven', label: 'news.example' }]]))
})

describe('LinkedIn post', () => {
  it('is written from the public newsletter alone, and lists the sources of the stories it used', async () => {
    expect(await writeLinkedInPost('ethan', 'me')).toEqual({
      post: { text: 'First.\n\nSecond?', story: 2, image, sources: [{ url: 'https://news.example/oven', label: 'news.example' }], tags: [oven] },
      suggested: 2,
    })
    const { system, prompt } = generateText.mock.calls[0][0]
    expect(prompt).toContain('1. Flour is up')
    expect(prompt).toContain('2. An oven recall.')
    expect(`${system}${prompt}`).not.toMatch(/PRIVATE|SECRET|call-1/)
    expect(publicLinks.mock.calls[0][0].also.map((s: { market: string[] }) => s.market)).toEqual([['b']])
  })

  it('tells the writer who reported each story, and keeps who to tag through edits', async () => {
    await writeLinkedInPost('ethan', 'me', choose(1))
    expect(generateText.mock.calls[0][0].prompt).toMatch(/1\. Flour is up[^]*Reported by: Bakery News[^]*2\. An oven recall\.\nReported by: Oven Digest/)
    expect(findTags.mock.calls[0][0]).toEqual(['a', 'a', 'b'])
    await editLinkedInPost('ethan', 'run-1', 'me', edit('Mine'))
    expect((await getLinkedInPosts('ethan')).posts.me!.tags).toEqual([bakery, oven])
  })

  it('keeps its story when the stories in the email change places', async () => {
    const both = run('run-1')
    const [flour] = both.overview.newsletter.items
    const eggs = { ...flour, title: 'Eggs are down', market: ['c'] }
    both.overview.newsletter.items = [flour, eggs]
    runs.splice(0, 1, both)
    generateText.mockResolvedValue(JSON.stringify({ stories: [1], paragraphs: ['First.'], image }))
    await writeLinkedInPost('ethan', 'me')
    both.overview.newsletter.items = [{ ...eggs, written: 2 }, { ...flour, written: 1 }] as unknown as (typeof flour)[]
    const { stories, posts } = await getLinkedInPosts('ethan')
    expect(stories[posts.me!.story - 1]).toBe('Flour is up')
    expect(helpPages.mock.lastCall![0].items[0].title).toBe('Flour is up')
  })

  it('leaves out a story that was cut, and the others keep their numbers', async () => {
    const two = run('run-1')
    const [flour] = two.overview.newsletter.items
    runs.splice(0, 1, two)
    await writeLinkedInPost('ethan', 'me')
    Object.assign(two.overview.newsletter, { items: [{ ...flour, title: 'Eggs are down', written: 2 }], cut: [{ ...flour, written: 1, at: 0 }] })
    generateText.mockClear().mockResolvedValue(JSON.stringify({ stories: [1, 3], paragraphs: ['First.'], image }))
    expect((await getLinkedInPosts('ethan')).cut).toEqual([1])
    expect((await writeLinkedInPost('ethan', 'me')).post.story).toBe(3)
    const { prompt } = generateText.mock.calls[0][0]
    expect(prompt).not.toContain('Flour is up')
    expect(prompt).toMatch(/2\. Eggs are down[^]*3\. An oven recall/)
    await expect(writeLinkedInPost('ethan', 'me', choose(1))).rejects.toThrow('was cut')
  })

  it('leads with the story of a single-topic issue, without the opinion or notes kept with it', async () => {
    const week = run('run-1')
    Object.assign(week.overview.newsletter, { format: 'topic', issue: { headline: 'Why not build it?', intro: 'A question.', story: '## Day one\n\nIt took [a day](https://a.example).', moment: 'PRIVATE PLAY', questions: ['PRIVATE QUESTION'], check: ['PRIVATE CHECK'], market: ['b'], writtenAt: 'w1' } })
    runs.splice(0, 1, week)
    generateText.mockResolvedValue(JSON.stringify({ stories: [1], paragraphs: ['First.'], image }))
    expect((await writeLinkedInPost('ethan', 'me')).post).toMatchObject({ story: 1, sources: [{ url: 'https://news.example/oven' }] })
    const { prompt } = generateText.mock.calls[0][0]
    expect(prompt).toMatch(/1\. Why not build it\?\nDay one\n\nIt took a day\.[^]*2\. Flour is up/)
    expect(prompt).not.toMatch(/PRIVATE/)
    // Also after a synthesis that was run by hand
    runs.unshift({ ...run('run-2'), trigger: 'manual' } as (typeof runs)[number])
    draftOf.run = 'run-1'
    expect((await getLinkedInPosts('ethan')).posts.me).toMatchObject({ story: 1 })
    draftOf.run = null
    runs.shift()
    // As a survey its stories have other numbers, so the post starts again
    Object.assign(week.overview.newsletter, { format: 'survey' })
    expect((await getLinkedInPosts('ethan')).posts.me ?? null).toBeNull()
  })

  it('still opens a post saved before there were tags', async () => {
    await writeLinkedInPost('ethan', 'me')
    const [[key, value]] = store
    const saved = JSON.parse(value)
    delete saved.posts.me.tags
    store.set(key, JSON.stringify(saved))
    expect((await getLinkedInPosts('ethan')).posts.me).toMatchObject({ text: 'First.\n\nSecond?', tags: null })
  })

  it('offers a first comment with the link where the product fits, and keeps it out of the post', async () => {
    expect((await getLinkedInPosts('ethan')).comments).toEqual([null, null])
    helpPages.mockResolvedValue([{ name: 'Flour', url: 'https://acme.example/flour' }])
    await writeLinkedInPost('ethan', 'me')
    expect((await getLinkedInPosts('ethan')).comments).toEqual(['PRIVATE PITCH\n\nSee how it works: https://acme.example/flour', null])
    expect(JSON.stringify(generateText.mock.calls)).not.toMatch(/PITCH|acme.example/)
  })

  it('writes in the voice asked for and keeps both', async () => {
    await writeLinkedInPost('ethan', 'me')
    await writeLinkedInPost('ethan', 'company')
    expect(generateText.mock.calls.map(([c]) => /Write as "(I|we)"/.exec(c.system)![1])).toEqual(['I', 'we'])
    expect(Object.keys((await getLinkedInPosts('ethan')).posts)).toEqual(['me', 'company'])
  })

  it("keeps edits, and doesn't show one person's post to another", async () => {
    await writeLinkedInPost('ethan', 'me')
    await editLinkedInPost('ethan', 'run-1', 'me', edit('Mine'))
    expect((await getLinkedInPosts('ethan')).posts.me).toMatchObject({ text: 'Mine', image: { figure: '6%', line: 'l', credit: 'Bakery News' }, sources: [{ label: 'news.example' }] })
    expect((await getLinkedInPosts('taylor')).posts).toEqual({})
  })

  it('writes about the story chosen, and remembers which one was suggested', async () => {
    expect((await getLinkedInPosts('ethan')).stories).toEqual(['Flour is up', 'An oven recall.'])
    await writeLinkedInPost('ethan', 'me')
    expect(generateText.mock.calls[0][0].prompt).not.toContain('AROUND STORY')
    // Even when the answer puts another story first
    expect(await writeLinkedInPost('ethan', 'me', choose(1))).toMatchObject({ post: { story: 1 }, suggested: 2 })
    expect(generateText.mock.calls[1][0].prompt).toContain('AROUND STORY 1.')
    expect((await getLinkedInPosts('ethan')).suggested).toBe(2)
  })

  it('keeps the colour chosen for later posts, until the brand colour is picked again', async () => {
    await writeLinkedInPost('ethan', 'me')
    await editLinkedInPost('ethan', 'run-1', 'me', edit('T', '#141414'))
    runs.unshift(run('run-2'))
    expect((await writeLinkedInPost('ethan', 'me')).post.image.color).toBe('#141414')
    expect((await writeLinkedInPost('ethan', 'company')).post.image.color).toBeUndefined()
    await editLinkedInPost('ethan', 'run-2', 'me', edit('T'))
    expect((await getLinkedInPosts('ethan')).posts.me!.image.color).toBeUndefined()
  })

  it('follows the saved strategy and words, and starts again when the newsletter is rewritten', async () => {
    store.set('communication_strategy', 'We never use puns.')
    store.set('preferred_wording', JSON.stringify({ spelling: 'british' }))
    await writeLinkedInPost('ethan', 'me')
    expect(generateText.mock.calls[0][0].system).toMatch(/never as a source[\s\S]*We never use puns\.[\s\S]*British spelling/)
    Object.assign(runs[0].overview as object, { newsletter: { ...run('run-1').overview.newsletter, rewrittenAt: '2026-12-23T10:00:00.000Z' } })
    expect((await getLinkedInPosts('ethan')).posts).toEqual({})
    await expect(writeLinkedInPost('ethan', 'me', choose(1))).rejects.toThrow('newer newsletter')
  })

  it('refuses a story that is not in the current newsletter', async () => {
    await expect(writeLinkedInPost('ethan', 'me', choose(1, 'run-0'))).rejects.toThrow('newer newsletter')
    await expect(writeLinkedInPost('ethan', 'me', choose(3))).rejects.toThrow('newer newsletter')
    expect(generateText).not.toHaveBeenCalled()
  })

  it('draws a PNG card, also when the logo is broken', async () => {
    expect(await drawLinkedInImage('ethan', 'me')).toBeNull()
    await writeLinkedInPost('ethan', 'me')
    const size = async () => {
      const png = Buffer.from((await drawLinkedInImage('ethan', 'me'))!)
      return [png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]
    }
    expect(await size()).toEqual(['PNG', 1080, 1350])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getEmailLogo.mockResolvedValue({ type: 'image/png', bytes: Buffer.from('not an image') })
    expect(await size()).toEqual(['PNG', 1080, 1350])
  })

  it('starts again with the next newsletter', async () => {
    await writeLinkedInPost('ethan', 'me')
    runs.unshift(run('run-2'))
    expect(await getLinkedInPosts('ethan')).toMatchObject({ synthesisId: 'run-2', posts: {} })
    await writeLinkedInPost('ethan', 'company')
    expect(Object.keys((await getLinkedInPosts('ethan')).posts)).toEqual(['company'])
    await expect(editLinkedInPost('ethan', 'run-1', 'me', edit('Late'))).rejects.toThrow('replaced')
  })

  it('saves nothing when the answer is unusable or there is no newsletter', async () => {
    generateText.mockResolvedValue('Sorry, no.')
    await expect(writeLinkedInPost('ethan', 'me')).rejects.toThrow()
    runs.length = 0
    await expect(writeLinkedInPost('ethan', 'me')).rejects.toThrow("isn't a newsletter yet")
    expect(store.size).toBe(0)
  })
})
